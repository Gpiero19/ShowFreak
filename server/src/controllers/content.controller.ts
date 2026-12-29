import { Request, Response } from 'express'
import { z } from 'zod'
import { prisma } from '../lib/prisma.js'
import { tmdb } from '../lib/tmdb.js'
import { logger } from '../lib/logger.js'
import { genreNames } from '../lib/genres.js'
import { tmdbTitle, tmdbYear } from '../services/tmdb.service.js'

const searchFilters = z.object({
  type: z.enum(['movie', 'tv']).optional(),
  page: z.coerce.number().int().min(1).max(500).default(1),
})

interface ContentItemBase {
  externalId: string
  contentType: 'movie' | 'tv'
  title: string
  posterPath: string | null
  voteAverage: number | null
  releaseYear: number | null
  genres: number[]
  overview: string
}

export const contentController = {
  async search(req: Request, res: Response) {
    try {
      const query = req.query.q

      if (typeof query !== 'string' || query.trim().length < 2) {
        return res.status(400).json({
          success: false,
          error: 'Search query must be at least 2 characters',
          code: 'INVALID_QUERY',
        })
      }

      const filters = searchFilters.safeParse(req.query)
      if (!filters.success) {
        return res.status(400).json({
          success: false,
          error: 'type must be movie or tv, and page must be between 1 and 500',
          code: 'VALIDATION_ERROR',
        })
      }

      const { type, page } = filters.data
      const contentTypes: ('movie' | 'tv')[] = type ? [type] : ['movie', 'tv']
      let total = 0
      let totalPages = 0
      const allResults: ContentItemBase[] = []
      const cacheUpserts: Parameters<typeof prisma.contentCache.upsert>[0][] = []
      const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000)

      for (const contentType of contentTypes) {
        const data = await (contentType === 'movie'
          ? tmdb.searchMovies(query, page)
          : tmdb.searchTVShows(query, page)
        )

        total += data.total_results ?? data.results?.length ?? 0
        totalPages = Math.max(totalPages, data.total_pages ?? 1)

        for (const item of data.results ?? []) {
          const releaseYear = tmdbYear(item)
          const cachePayload = {
            title: tmdbTitle(item),
            posterPath: item.poster_path,
            voteAverage: item.vote_average,
            releaseYear,
            genres: item.genre_ids || [],
            overview: item.overview || '',
            cachedAt: new Date(),
            expiresAt,
          }

          cacheUpserts.push({
            where: { externalId_contentType: { externalId: item.id.toString(), contentType } },
            update: cachePayload,
            create: { externalId: item.id.toString(), contentType, ...cachePayload },
          })

          allResults.push({
            externalId: item.id.toString(),
            contentType,
            title: tmdbTitle(item),
            posterPath: item.poster_path,
            voteAverage: item.vote_average,
            releaseYear,
            genres: item.genre_ids || [],
            overview: item.overview || '',
          })
        }
      }

      await prisma.$transaction(cacheUpserts.map(args => prisma.contentCache.upsert(args)))

      // Sort results by vote average (descending)
      allResults.sort((a, b) => (b.voteAverage || 0) - (a.voteAverage || 0))

      return res.json({
        success: true,
        data: {
          data: allResults,
          pagination: {
            page,
            limit: 20 * contentTypes.length, // TMDB returns fixed pages of 20 per type
            total,
            totalPages,
          },
        },
      })
    } catch (error) {
      logger.error({ err: error }, 'Content search error')
      res.status(500).json({
        success: false,
        error: 'Internal server error',
        code: 'INTERNAL_ERROR',
      })
    }
  },

  async getDetails(req: Request, res: Response) {
    try {
      const { id } = req.params
      const { type } = req.query

      if (!type || !['movie', 'tv'].includes(type as string)) {
        return res.status(400).json({
          success: false,
          error: 'Content type (movie or tv) is required',
          code: 'INVALID_CONTENT_TYPE',
        })
      }

      const contentType = type as 'movie' | 'tv'

      // Check cache first — skip TMDB if we have a fresh entry with overview
      const cached = await prisma.contentCache.findFirst({
        where: {
          externalId: id,
          contentType,
          expiresAt: { gt: new Date() },
          overview: { not: null },
        },
      })

      if (cached) {
        return res.json({
          success: true,
          data: {
            externalId: id,
            contentType,
            title: cached.title,
            posterPath: cached.posterPath,
            voteAverage: cached.voteAverage ? Number(cached.voteAverage) : null,
            releaseYear: cached.releaseYear,
            genres: genreNames(cached.genres),
            overview: cached.overview ?? '',
            tagline: null,
            runtime: null,
            status: '',
            voteCount: null,
            popularity: null,
            backdropPath: null,
            originalLanguage: '',
          },
        })
      }

      // Cache miss or expired — fetch from TMDB
      const data = await (contentType === 'movie'
        ? tmdb.getMovieDetails(id)
        : tmdb.getTVShowDetails(id)
      )

      const genreIds = data.genres?.map(g => g.id) || []
      const names = data.genres?.map(g => g.name) || []
      const releaseYear = tmdbYear(data)
      const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000)

      await prisma.contentCache.upsert({
        where: { externalId_contentType: { externalId: id, contentType } },
        update: {
          title: tmdbTitle(data),
          posterPath: data.poster_path,
          voteAverage: data.vote_average,
          releaseYear,
          genres: genreIds,
          overview: data.overview || '',
          cachedAt: new Date(),
          expiresAt,
        },
        create: {
          externalId: id,
          contentType,
          title: tmdbTitle(data),
          posterPath: data.poster_path,
          voteAverage: data.vote_average,
          releaseYear,
          genres: genreIds,
          overview: data.overview || '',
          cachedAt: new Date(),
          expiresAt,
        },
      })

      return res.json({
        success: true,
        data: {
          externalId: id,
          contentType,
          title: tmdbTitle(data),
          posterPath: data.poster_path,
          voteAverage: data.vote_average,
          releaseYear,
          genres: names,
          overview: data.overview || '',
          tagline: data.tagline,
          runtime: data.runtime || data.episode_run_time?.[0] || null,
          status: data.status || '',
          voteCount: data.vote_count,
          popularity: data.popularity,
          backdropPath: data.backdrop_path,
          originalLanguage: data.original_language || '',
        },
      })
    } catch (error) {
      logger.error({ err: error }, 'Content details error')
      if ((error as { response?: { status?: number } }).response?.status === 404) {
        return res.status(404).json({
          success: false,
          error: 'Content not found',
          code: 'NOT_FOUND',
        })
      }
      res.status(500).json({
        success: false,
        error: 'Internal server error',
        code: 'INTERNAL_ERROR',
      })
    }
  },

  async getSimilar(req: Request, res: Response) {
    try {
      const { id } = req.params
      const { type } = req.query
      const page = parseInt(req.query.page as string, 10) || 1

      if (!type || !['movie', 'tv'].includes(type as string)) {
        return res.status(400).json({
          success: false,
          error: 'Content type (movie or tv) is required',
          code: 'INVALID_CONTENT_TYPE',
        })
      }

      const contentType = type as 'movie' | 'tv'

      const data = await (contentType === 'movie'
        ? tmdb.getSimilarMovies(id, page)
        : tmdb.getSimilarTVShows(id, page)
      )

      const results = (data.results || []).map((item) => ({
        externalId: item.id.toString(),
        contentType,
        title: tmdbTitle(item),
        posterPath: item.poster_path,
        voteAverage: item.vote_average,
        releaseYear: tmdbYear(item),
        overview: item.overview || '',
      }))

      return res.json({
        success: true,
        data: results,
      })
    } catch (error) {
      logger.error({ err: error }, 'Content similar error')
      res.status(500).json({
        success: false,
        error: 'Internal server error',
        code: 'INTERNAL_ERROR',
      })
    }
  },
}
