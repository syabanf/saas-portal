import Fastify, { type FastifyInstance, type FastifyServerOptions } from 'fastify'
import { sql } from 'drizzle-orm'
import { registerBillingRoutes } from './billing/routes'
import type { Db } from './db/client'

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

  app.setErrorHandler(
    (err: Error & { statusCode?: number; code?: string; validation?: unknown }, req, reply) => {
      const status = err.statusCode && err.statusCode >= 400 ? err.statusCode : 500
      if (status >= 500) req.log.error({ err }, 'request failed')
      else req.log.warn({ err: { message: err.message, code: err.code } }, 'request rejected')
      void reply.status(status).send({
        error: {
          code: err.code ?? (status >= 500 ? 'INTERNAL_ERROR' : 'BAD_REQUEST'),
          message: status >= 500 ? 'Internal server error' : err.message,
          requestId: req.id,
        },
      })
    },
  )

  app.setNotFoundHandler((req, reply) => {
    void reply
      .status(404)
      .send({ error: { code: 'NOT_FOUND', message: 'Route not found', requestId: req.id } })
  })

  if (deps.db) registerBillingRoutes(app, deps)

  app.get('/health', async (_req, reply) => {
    try {
      await deps.pingDb()
      return { status: 'ok', db: 'ok' }
    } catch (err) {
      app.log.error({ err }, 'health db ping failed')
      return reply.status(503).send({ status: 'degraded', db: 'down' })
    }
  })

  return app
}
