import express, { Application, Request, Response, NextFunction } from 'express'
import cors from 'cors'
import helmet from 'helmet'
import pinoHttp from 'pino-http'
import * as Sentry from '@sentry/node'
import { config } from './config/index.js'
import { logger } from './lib/logger.js'
import authRoutes from './routes/auth.routes.js'
import contentRoutes from './routes/content.routes.js'
import libraryRoutes from './routes/library.routes.js'
import preferencesRoutes from './routes/preferences.routes.js'
import recommendationsRoutes from './routes/recommendations.routes.js'

const app: Application = express()

// Without this, the rate limiter sees the host's proxy as one client shared by every visitor.
// Set it to the exact number of proxies: too high lets clients spoof their IP.
app.set('trust proxy', config.server.trustProxyHops)

const allowedOrigin = process.env.CORS_ORIGIN || 'http://localhost:5173'

app.use(helmet())
app.use(cors({ origin: allowedOrigin, credentials: true }))
app.use(pinoHttp({ logger }))
app.use(express.json())

app.get('/health', (_req: Request, res: Response) => {
  res.json({ status: 'ok' })
})

app.use('/api/auth', authRoutes)
app.use('/api/content', contentRoutes)
app.use('/api/library', libraryRoutes)
app.use('/api/preferences', preferencesRoutes)
app.use('/api/recommendations', recommendationsRoutes)

app.use((_req: Request, res: Response) => {
  res.status(404).json({ success: false, error: 'Not found', code: 'NOT_FOUND' })
})

if (process.env.SENTRY_DSN) {
  Sentry.setupExpressErrorHandler(app)
}

app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
  logger.error({ err }, 'Unhandled error')
  res.status(500).json({
    success: false,
    error: 'Internal server error',
    code: 'INTERNAL_ERROR',
  })
})

export default app
