import { prisma } from './prisma.js'

const LIST_CACHE_TTL_MS = 60 * 60 * 1000

interface ListItem {
  externalId: string
  contentType: string
  title: string
  posterPath: string | null
  voteAverage: number | null
  releaseYear: number | null
  genres: number[]
}

/** Gives titles added or disliked straight from a card a cache row to join with. Never overwrites fuller rows. */
export async function cacheListItems(items: ListItem[]) {
  const expiresAt = new Date(Date.now() + LIST_CACHE_TTL_MS)
  await prisma.contentCache.createMany({
    data: items.map(({ externalId, contentType, title, posterPath, voteAverage, releaseYear, genres }) => ({
      externalId, contentType, title, posterPath, voteAverage, releaseYear, genres, expiresAt,
    })),
    skipDuplicates: true,
  })
}
