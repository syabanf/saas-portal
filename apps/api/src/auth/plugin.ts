import type { FastifyInstance } from 'fastify'
import fp from 'fastify-plugin'
import { forbidden } from '../lib/errors'
import { SESSION_COOKIE, type Authenticator, type Principal } from './principal'

declare module 'fastify' {
  interface FastifyRequest {
    principal: Principal | null
  }
}

export const CSRF_HEADER = 'x-reddie-csrf'
const SAFE = new Set(['GET', 'HEAD', 'OPTIONS'])

/**
 * Resolves `req.principal` through the authenticator chain and enforces CSRF for cookie-authenticated
 * mutations: browsers cannot attach a custom header cross-site without a CORS preflight.
 */
export const authPlugin = fp(async (app: FastifyInstance, opts: { authenticators: Authenticator[] }) => {
  app.decorateRequest('principal', null)
  app.addHook('onRequest', async (req) => {
    if (!req.url.startsWith('/v1/')) return
    const hasCookie = !!req.cookies?.[SESSION_COOKIE]
    if (!SAFE.has(req.method) && hasCookie && !req.headers[CSRF_HEADER]) {
      throw forbidden(`Missing ${CSRF_HEADER} header`, 'CSRF_REQUIRED')
    }
    for (const a of opts.authenticators) {
      const p = await a(req)
      if (p) { req.principal = p; break }
    }
  })
})
