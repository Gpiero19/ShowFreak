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
  /** The library title that best explains this pick, by shared genres and how highly it was rated. */
  becauseOf?: { title: string; personalRating: number | null }
}

interface WatchedItem {
  contentType: string
  title: string
  personalRating: number | null
  genres: number[]
}

interface Chunk {
  items: RecommendationItem[]
  isLast: boolean
}

const MIN_VOTE_AVERAGE = 6
// Without a floor, vote_average.desc surfaces unknown titles with a single 10/10 vote.
const MIN_VOTE_COUNT = 500
const MAX_TMDB_PAGES = 25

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

function closestMatch(item: RecommendationItem, watched: WatchedItem[]) {
  let best: WatchedItem | undefined
  let bestScore = 0
  for (const candidate of watched) {
    if (candidate.contentType !== item.contentType) continue
    const shared = candidate.genres.filter(id => item.genres.includes(id)).length
    const combined = new Set([...candidate.genres, ...item.genres]).size
    // Share of genres in common, so a broad title does not end up explaining everything
    const score = (shared / combined) * ratingWeight(candidate.personalRating)
    if (score > bestScore) {
      best = candidate
      bestScore = score
    }
  }
  return { score: bestScore, becauseOf: best && { title: best.title, personalRating: best.personalRating } }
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
    const watched: WatchedItem[] = libraryItems
      .filter(item => item.status === 'watched')
      .map(({ contentType, personalRating, content_cache }) => ({
        contentType,
        title: content_cache.title,
        personalRating,
        genres: Array.isArray(content_cache.genres) ? content_cache.genres.map(Number) : [],
      }))
    for (const { contentType, personalRating, genres } of watched) {
      if (contentType !== 'movie' && contentType !== 'tv') continue
      for (const id of genres) {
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
              (data.results ?? []).map(result => {
                const item = toItem(result, queries[i].type, 'genre_preference')
                const { score, becauseOf } = closestMatch(item, watched)
                return { score, item: { ...item, becauseOf } }
              }),
            )
            .sort((a, b) => b.score - a.score || (b.item.voteAverage ?? 0) - (a.item.voteAverage ?? 0))
            .map(({ item }) => item),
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
}
