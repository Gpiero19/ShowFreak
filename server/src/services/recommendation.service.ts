import { prisma } from '../lib/prisma.js'
import { tmdb } from '../lib/tmdb.js'
import { ContentType, TMDBListItem, TMDBPage, tmdbTitle, tmdbYear } from './tmdb.service.js'

type Source = 'genre_preference' | 'similar_to' | 'trending'

interface RecommendationItem {
  externalId: string
  contentType: ContentType
  title: string
  posterPath: string | null
  voteAverage: number | null
  releaseYear: number | null
  genres: number[]
  source: Source
}

interface Chunk {
  items: RecommendationItem[]
  isLast: boolean
}

const MIN_VOTE_AVERAGE = 6
// Without a floor, vote_average.desc surfaces unknown titles with a single 10/10 vote.
const MIN_VOTE_COUNT = 500
const MAX_TMDB_PAGES = 25
const CACHE_TTL_MS = 60 * 60 * 1000

const keyOf = (item: { contentType: string; externalId: string }) => `${item.contentType}:${item.externalId}`

const toItem = (item: TMDBListItem, contentType: ContentType, source: Source): RecommendationItem => ({
  externalId: item.id.toString(),
  contentType,
  title: tmdbTitle(item),
  posterPath: item.poster_path,
  voteAverage: item.vote_average,
  releaseYear: tmdbYear(item),
  genres: item.genre_ids ?? [],
  source,
})

function ratingWeight(rating: number | null): number {
  if (rating === 5) return 3
  if (rating === 4) return 2
  if (rating === 3) return 1
  return 0.5
}

/**
 * Filtering makes our pages drift from TMDB's, so walk TMDB from its first page and slice the
 * filtered stream. A page shorter than `limit` means there is nothing left.
 * ponytail: re-reads earlier TMDB pages on deep scrolls; cache chunks if that gets slow.
 */
async function collectPage(
  fetchChunk: (page: number) => Promise<Chunk>,
  excluded: Set<string>,
  page: number,
  limit: number,
) {
  const seen = new Set(excluded)
  const collected: RecommendationItem[] = []

  for (let tmdbPage = 1; tmdbPage <= MAX_TMDB_PAGES && collected.length < page * limit; tmdbPage++) {
    const chunk = await fetchChunk(tmdbPage)
    for (const item of chunk.items) {
      if (seen.has(keyOf(item))) continue
      seen.add(keyOf(item))
      collected.push(item)
    }
    if (chunk.isLast) break
  }

  return { items: collected.slice((page - 1) * limit, page * limit), isEmpty: collected.length === 0 }
}

const isLastPage = (data: TMDBPage, page: number) => page >= (data.total_pages ?? 1)

const toResult = (items: RecommendationItem[], basedOn: string, page: number, limit: number) => ({
  items,
  basedOn,
  pagination: {
    page,
    limit,
    total: (page - 1) * limit + items.length,
    totalPages: items.length === limit ? page + 1 : page,
  },
})

export const recommendationService = {
  async getRecommendations(userId: string, limit: number = 20, basedOn?: string, page: number = 1) {
    if (basedOn) {
      const [contentId, type] = basedOn.split(':')
      if (contentId && (type === 'movie' || type === 'tv')) {
        return this.getSimilarRecommendations(userId, contentId, type, limit, page)
      }
    }

    const [libraryItems, dislikes] = await Promise.all([
      prisma.libraryItem.findMany({ where: { userId }, include: { content_cache: true } }),
      prisma.userPreference.findMany({ where: { userId }, select: { externalId: true, contentType: true } }),
    ])
    const excluded = new Set([...libraryItems, ...dislikes].map(keyOf))

    // Movie and TV genre ids differ (e.g. Action is 28 vs 10759), so each type gets its own weights.
    const weights: Record<ContentType, Record<string, number>> = { movie: {}, tv: {} }
    for (const { status, personalRating, contentType, content_cache } of libraryItems) {
      if (status !== 'watched' || (contentType !== 'movie' && contentType !== 'tv')) continue
      const genres = Array.isArray(content_cache.genres) ? content_cache.genres : []
      for (const genreId of genres) {
        const id = String(genreId)
        weights[contentType][id] = (weights[contentType][id] ?? 0) + ratingWeight(personalRating)
      }
    }

    const topGenres = (type: ContentType) =>
      Object.entries(weights[type])
        .sort(([, a], [, b]) => b - a)
        .slice(0, 3)
        .map(([id]) => id)

    const queries = (['movie', 'tv'] as const)
      .map(type => ({ type, genres: topGenres(type) }))
      .filter(({ genres }) => genres.length > 0)

    if (queries.length === 0) return this.getTrendingRecommendations(limit, page, excluded)

    const { items, isEmpty } = await collectPage(
      async tmdbPage => {
        const responses = await Promise.all(
          queries.map(({ type, genres }) =>
            tmdb.client.get<TMDBPage>(`/discover/${type}`, {
              params: {
                with_genres: genres.join('|'), // "|" = any of these genres, "," = all of them
                sort_by: 'vote_average.desc',
                'vote_average.gte': MIN_VOTE_AVERAGE,
                'vote_count.gte': MIN_VOTE_COUNT,
                page: tmdbPage,
              },
            }),
          ),
        )
        return {
          items: responses
            .flatMap(({ data }, i) =>
              (data.results ?? []).map(item => toItem(item, queries[i].type, 'genre_preference')),
            )
            .sort((a, b) => (b.voteAverage ?? 0) - (a.voteAverage ?? 0)),
          isLast: responses.every(({ data }) => isLastPage(data, tmdbPage)),
        }
      },
      excluded,
      page,
      limit,
    )

    if (isEmpty) {
      return { ...(await this.getTrendingRecommendations(limit, page, excluded)), basedOn: 'trending_fallback' }
    }

    const usedGenres = [...new Set(queries.flatMap(q => q.genres))]
    return toResult(items, `genres:${usedGenres.join(',')}`, page, limit)
  },

  async getSimilarRecommendations(
    userId: string,
    contentId: string,
    type: ContentType,
    limit: number = 20,
    page: number = 1,
  ) {
    const select = { externalId: true, contentType: true }
    const [libraryItems, dislikes] = await Promise.all([
      prisma.libraryItem.findMany({ where: { userId }, select }),
      prisma.userPreference.findMany({ where: { userId }, select }),
    ])

    const { items } = await collectPage(
      async tmdbPage => {
        const data = await (type === 'movie'
          ? tmdb.getSimilarMovies(contentId, tmdbPage)
          : tmdb.getSimilarTVShows(contentId, tmdbPage))
        return {
          items: (data.results ?? []).map(item => toItem(item, type, 'similar_to')),
          isLast: isLastPage(data, tmdbPage),
        }
      },
      new Set([...libraryItems, ...dislikes].map(keyOf)),
      page,
      limit,
    )

    return toResult(items, `similar_to:${contentId}`, page, limit)
  },

  async getTrendingRecommendations(limit: number = 20, page: number = 1, excluded: Set<string> = new Set()) {
    const { items } = await collectPage(
      async tmdbPage => {
        const data = await tmdb.getTrending('all', 'week', tmdbPage)
        return {
          // /trending/all also returns people
          items: (data.results ?? []).flatMap(item =>
            item.media_type === 'movie' || item.media_type === 'tv'
              ? [toItem(item, item.media_type, 'trending')]
              : [],
          ),
          isLast: isLastPage(data, tmdbPage),
        }
      },
      excluded,
      page,
      limit,
    )

    return toResult(items, 'trending', page, limit)
  },

  /** Lets the library and dislikes pages show a title for items added straight from a recommendation card. */
  async cacheItems(items: RecommendationItem[]) {
    const expiresAt = new Date(Date.now() + CACHE_TTL_MS)
    await prisma.contentCache.createMany({
      data: items.map(({ source: _source, ...item }) => ({ ...item, expiresAt })),
      skipDuplicates: true,
    })
  },
}
