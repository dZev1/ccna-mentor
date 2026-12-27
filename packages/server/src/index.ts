import { Hono, type Context } from 'hono'
import { HTTPException } from 'hono/http-exception'
import { secureHeaders } from 'hono/secure-headers'
import type { Database_ } from './db/client.ts'
import { attemptRoutes } from './routes/attempts.ts'
import { backupRoutes } from './routes/backup.ts'
import { createBodyLimit } from './routes/body.ts'
import { editorRoutes } from './routes/editor.ts'
import { healthRoutes } from './routes/health.ts'
import { importRoutes } from './routes/imports.ts'
import { labRoutes } from './routes/labs.ts'
import { metaRoutes } from './routes/meta.ts'
import { planRoutes } from './routes/plan.ts'
import { reviewRoutes } from './routes/reviews.ts'
import { settingsRoutes } from './routes/settings.ts'
import { showRoutes } from './routes/show.ts'
import { statsRoutes } from './routes/stats.ts'
import { subnetRoutes } from './routes/subnet.ts'
import { mountStaticFrontend } from './static.ts'

export const API_PREFIX = '/api'
export const DEFAULT_API_BODY_LIMIT = 2 * 1024 * 1024

const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE'])

function isLoopbackHostname(hostname: string): boolean {
  const normalized = hostname.toLowerCase()
  return (
    normalized === 'localhost' ||
    normalized === '127.0.0.1' ||
    normalized === '[::1]' ||
    normalized === '::1'
  )
}

function isAllowedOrigin(originHeader: string, c: Context): boolean {
  let originUrl: URL
  try {
    originUrl = new URL(originHeader)
  } catch {
    return false
  }
  if (originUrl.protocol !== 'http:' && originUrl.protocol !== 'https:') {
    return false
  }

  const requestUrl = new URL(c.req.url)
  const hostHeader = c.req.header('host')
  let requestHost = requestUrl.host.toLowerCase()
  let requestHostname = requestUrl.hostname
  if (hostHeader !== undefined) {
    try {
      const parsed = new URL(`${requestUrl.protocol}//${hostHeader}`)
      requestHost = parsed.host.toLowerCase()
      requestHostname = parsed.hostname
    } catch {
      return false
    }
  }

  if (originUrl.host.toLowerCase() === requestHost) {
    return true
  }
  return isLoopbackHostname(originUrl.hostname) && isLoopbackHostname(requestHostname)
}

export interface CreateAppOptions {
  readonly staticDir?: string
}

export function createApp(
  db: Database_,
  databaseFile: string,
  version: string,
  options: CreateAppOptions = {},
) {
  const app = new Hono()
  app.use('*', secureHeaders())

  app.use(`${API_PREFIX}/*`, async (c, next) => {
    if (MUTATING_METHODS.has(c.req.method)) {
      const origin = c.req.header('origin')
      if (origin !== undefined && !isAllowedOrigin(origin, c)) {
        return c.json({ error: 'cross-origin request blocked' }, 403)
      }
    }
    return next()
  })

  const defaultBodyLimit = createBodyLimit(DEFAULT_API_BODY_LIMIT)
  app.use(`${API_PREFIX}/*`, async (c, next) => {
    if (
      c.req.method === 'POST' &&
      (c.req.path === `${API_PREFIX}/imports` ||
        c.req.path === `${API_PREFIX}/backup/import`)
    ) {
      return next()
    }
    return defaultBodyLimit(c, next)
  })

  app.route(`${API_PREFIX}/health`, healthRoutes(db, databaseFile, version))
  app.route(`${API_PREFIX}/meta`, metaRoutes(db))
  app.route(`${API_PREFIX}/labs`, labRoutes(db))
  app.route(`${API_PREFIX}/show`, showRoutes(db))
  app.route(`${API_PREFIX}/subnet`, subnetRoutes(db))
  app.route(`${API_PREFIX}`, attemptRoutes(db))
  app.route(`${API_PREFIX}`, reviewRoutes(db))
  app.route(`${API_PREFIX}`, settingsRoutes(db))
  app.route(`${API_PREFIX}`, statsRoutes(db))
  app.route(`${API_PREFIX}`, planRoutes(db))
  app.route(`${API_PREFIX}`, importRoutes(db))
  app.route(`${API_PREFIX}`, backupRoutes(db))
  app.route(`${API_PREFIX}`, editorRoutes(db))

  if (options.staticDir !== undefined) {
    mountStaticFrontend(app, options.staticDir)
  }

  app.notFound((c) => c.json({ error: 'not found' }, 404))

  app.onError((error, c) => {
    if (error instanceof HTTPException) {
      return error.getResponse()
    }
    console.error(error)
    return c.json({ error: 'internal server error' }, 500)
  })

  return app
}
