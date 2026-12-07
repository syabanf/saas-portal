import Fastify, { type FastifyInstance, type FastifyServerOptions } from 'fastify'
import { sql } from 'drizzle-orm'
import cookie from '@fastify/cookie'
import rateLimit from '@fastify/rate-limit'
import { registerBillingRoutes } from './billing/routes'
import type { Db } from './db/client'
import { authPlugin } from './auth/plugin'
import { sessionAuthenticator, type SessionOptions } from './auth/principal'
import type { GoogleVerifier } from './auth/google'
import type { Mailer } from './lib/mailer'
import { authRoutes } from './routes/auth'
import { orgRoutes, listOrgsFor, requireOrgRole } from './routes/orgs'
import { DEFAULT_LIMITS, type AuthLimits } from './routes/context'

export interface ApiDeps {
  db: Db
  mailer: Mailer
  google?: GoogleVerifier
  session: SessionOptions
  appUrl: string
  limits?: Partial<AuthLimits>
}

export interface AppDeps {
  /** Billing database, omitted by health-only unit tests. */
  db?: Db
  /** Pluggable authorization seam. Auth package replaces the dev/test header implementation. */
  requireOrgAdmin?: (
    request: import('fastify').FastifyRequest,
    orgId: string,
  ) => Promise<{ userId: string }> | { userId: string }
  /** Replaceable provider adapter; FakeXendit is development/test-only. */
  paymentProvider?: import('./billing/payments').PaymentProvider
  /** Returns when the database answers; throws otherwise. Injected for tests. */
  pingDb: () => Promise<void>
  /** When present, the /v1 auth + organization API is mounted. */
  api?: ApiDeps
}

export function dbPinger(db: Db): AppDeps['pingDb'] {
  return async () => {
    await db.execute(sql`select 1`)
  }
}

export function buildApp(deps: AppDeps, opts: FastifyServerOptions = {}): FastifyInstance {
  const app = Fastify({
    logger: false,
    genReqId: () => crypto.randomUUID(),
    ...opts,
  })

  app.setErrorHandler((err: Error & { statusCode?: number; code?: string; details?: unknown }, req, reply) => {
    const status = err.statusCode && err.statusCode >= 400 ? err.statusCode : 500
    if (status >= 500) req.log.error({ err }, 'request failed')
    else req.log.warn({ err: { message: err.message, code: err.code } }, 'request rejected')
    void reply.status(status).send({
      error: {
        code: err.code ?? (status >= 500 ? 'INTERNAL_ERROR' : 'BAD_REQUEST'),
        message: status >= 500 ? 'Internal server error' : err.message,
        ...(status < 500 && err.details !== undefined ? { details: err.details } : {}),
        requestId: req.id,
      },
    })
  })

  app.setNotFoundHandler((req, reply) => {
    void reply
      .status(404)
      .send({ error: { code: 'NOT_FOUND', message: 'Route not found', requestId: req.id } })
  })

  if (deps.db && !deps.api) registerBillingRoutes(app, deps)

  app.get('/health', async (_req, reply) => {
    try {
      await deps.pingDb()
      return { status: 'ok', db: 'ok' }
    } catch (err) {
      app.log.error({ err }, 'health db ping failed')
      return reply.status(503).send({ status: 'degraded', db: 'down' })
    }
  })

  if (deps.api) {
    const api = deps.api
    void app.register(async (v1) => {
      await v1.register(cookie)
      await v1.register(rateLimit, {
        global: false,
        errorResponseBuilder: (_req, ctx) => Object.assign(new Error(`Too many requests, retry in ${ctx.after}`), { statusCode: 429, code: 'RATE_LIMITED' }),
      })
      await v1.register(authPlugin, { authenticators: [sessionAuthenticator(api.db)] })
      const ctx = {
        ...api, limits: { ...DEFAULT_LIMITS, ...api.limits }, listOrgs: listOrgsFor(api.db),
      }
      await authRoutes(v1, ctx)
      await orgRoutes(v1, ctx)
      registerBillingRoutes(v1, {
        ...deps,
        db: api.db,
        requireOrgAdmin: deps.requireOrgAdmin ?? ((request, orgId) =>
          requireOrgRole(api.db, request, orgId, ['owner', 'admin'])),
      })
    })
  }

  return app
}
