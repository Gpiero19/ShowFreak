import { Request, Response } from 'express'
import { Prisma } from '@prisma/client'
import { z } from 'zod'
import { prisma } from '../lib/prisma.js'
import { logger } from '../lib/logger.js'
import { AuthRequest } from '../middleware/auth.middleware.js'

const contentTypeSchema = z.enum(['movie', 'tv'])
const statusSchema = z.enum(['watched', 'favorite', 'wishlist'])
const ratingSchema = z.number().int().min(1).max(5)

const listQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  sort: z.enum(['created_at', 'vote_average', 'release_year', 'personal_rating', 'title']).catch('created_at'),
  order: z.enum(['asc', 'desc']).catch('desc'),
  status: statusSchema.optional(),
  type: contentTypeSchema.optional(),
  genre: z.coerce.number().int().optional(),
  q: z.string().optional(),
  externalId: z.string().optional(),
  minImdbRating: z.coerce.number().optional(),
  minPersonalRating: z.coerce.number().optional(),
})

const createSchema = z.object({
  externalId: z.string().min(1).max(50),
  contentType: contentTypeSchema,
  status: statusSchema,
  personalRating: ratingSchema.nullish(),
})

const updateSchema = z.object({
  status: statusSchema.optional(),
  personalRating: ratingSchema.nullable().optional(),
  notes: z.string().nullable().optional(),
  watchedAt: z.coerce.date().nullable().optional(),
})

type LibraryRow = Prisma.LibraryItemGetPayload<{ include: { content_cache: true } }>

function toResponse({ content_cache, ...item }: LibraryRow) {
  return {
    ...item,
    title: content_cache.title,
    posterPath: content_cache.posterPath,
    voteAverage: content_cache.voteAverage ? Number(content_cache.voteAverage) : null,
    releaseYear: content_cache.releaseYear,
    genres: Array.isArray(content_cache.genres) ? content_cache.genres : [],
  }
}

function sendValidationError(res: Response, error: z.ZodError) {
  const issue = error.issues[0]
  if (issue.path[0] === 'personalRating') {
    return res.status(400).json({
      success: false,
      error: 'Personal rating must be an integer between 1 and 5',
      code: 'INVALID_RATING',
    })
  }
  return res.status(400).json({
    success: false,
    error: `Invalid ${issue.path.join('.') || 'request'}: ${issue.message}`,
    code: 'VALIDATION_ERROR',
  })
}

function sendInternalError(res: Response, error: unknown, context: string) {
  logger.error({ err: error }, context)
  return res.status(500).json({ success: false, error: 'Internal server error', code: 'INTERNAL_ERROR' })
}

function sendNotFound(res: Response) {
  return res.status(404).json({ success: false, error: 'Library item not found', code: 'NOT_FOUND' })
}

function sendAlreadyExists(res: Response, existing?: unknown) {
  return res.status(409).json({
    success: false,
    error: 'Item already exists in library',
    code: 'ALREADY_EXISTS',
    data: existing,
  })
}

export const libraryController = {
  async getAll(req: Request, res: Response) {
    try {
      const parsed = listQuerySchema.safeParse(req.query)
      if (!parsed.success) return sendValidationError(res, parsed.error)

      const { page, limit, sort, order, status, type, genre, q, externalId, minImdbRating, minPersonalRating } =
        parsed.data

      const where: Prisma.LibraryItemWhereInput = {
        userId: (req as AuthRequest).user!.id,
        externalId,
        status,
        contentType: type,
        personalRating: minPersonalRating ? { gte: Math.ceil(minPersonalRating) } : undefined,
        content_cache: {
          title: q ? { contains: q, mode: 'insensitive' } : undefined,
          genres: genre ? { array_contains: [genre] } : undefined,
          voteAverage: minImdbRating ? { gte: minImdbRating } : undefined,
        },
      }

      const orderBy = {
        created_at: { createdAt: order },
        personal_rating: { personalRating: { sort: order, nulls: 'last' } },
        vote_average: { content_cache: { voteAverage: { sort: order, nulls: 'last' } } },
        release_year: { content_cache: { releaseYear: { sort: order, nulls: 'last' } } },
        title: { content_cache: { title: order } },
      }[sort] as Prisma.LibraryItemOrderByWithRelationInput

      const [total, items] = await Promise.all([
        prisma.libraryItem.count({ where }),
        prisma.libraryItem.findMany({
          where,
          include: { content_cache: true },
          orderBy: [orderBy, { id: 'asc' }], // tie-breaker keeps pages stable
          skip: (page - 1) * limit,
          take: limit,
        }),
      ])

      return res.json({
        success: true,
        data: {
          data: items.map(toResponse),
          pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
        },
      })
    } catch (error) {
      return sendInternalError(res, error, 'Library getAll error')
    }
  },

  async create(req: Request, res: Response) {
    try {
      const { externalId, contentType, status } = req.body
      if (!externalId || !contentType || !status) {
        return res.status(400).json({
          success: false,
          error: 'externalId, contentType, and status are required',
          code: 'MISSING_FIELDS',
        })
      }

      const parsed = createSchema.safeParse(req.body)
      if (!parsed.success) return sendValidationError(res, parsed.error)

      const userId = (req as AuthRequest).user!.id
      const existing = await prisma.libraryItem.findFirst({
        where: { userId, externalId: parsed.data.externalId, contentType: parsed.data.contentType },
      })
      if (existing) return sendAlreadyExists(res, existing)

      const libraryItem = await prisma.libraryItem.create({
        data: { userId, ...parsed.data },
        include: { content_cache: true },
      })

      return res.status(201).json({ success: true, data: toResponse(libraryItem) })
    } catch (error) {
      const code = error instanceof Prisma.PrismaClientKnownRequestError ? error.code : undefined
      if (code === 'P2002') return sendAlreadyExists(res)
      if (code === 'P2003') {
        return res.status(404).json({
          success: false,
          error: 'Content not found. Open its details page before adding it.',
          code: 'CONTENT_NOT_FOUND',
        })
      }
      return sendInternalError(res, error, 'Library create error')
    }
  },

  async update(req: Request, res: Response) {
    try {
      const { id } = req.params
      const parsed = updateSchema.safeParse(req.body)
      if (!parsed.success) return sendValidationError(res, parsed.error)

      const existing = await prisma.libraryItem.findFirst({
        where: { id, userId: (req as AuthRequest).user!.id },
      })
      if (!existing) return sendNotFound(res)

      const libraryItem = await prisma.libraryItem.update({
        where: { id },
        data: parsed.data,
        include: { content_cache: true },
      })

      return res.json({ success: true, data: toResponse(libraryItem) })
    } catch (error) {
      return sendInternalError(res, error, 'Library update error')
    }
  },

  async delete(req: Request, res: Response) {
    try {
      const { id } = req.params
      const existing = await prisma.libraryItem.findFirst({
        where: { id, userId: (req as AuthRequest).user!.id },
      })
      if (!existing) return sendNotFound(res)

      await prisma.libraryItem.delete({ where: { id } })
      return res.status(204).send()
    } catch (error) {
      return sendInternalError(res, error, 'Library delete error')
    }
  },
}
