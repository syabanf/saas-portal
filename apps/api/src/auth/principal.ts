import type { FastifyReply, FastifyRequest } from 'fastify'
import { and, eq, gt, isNull } from 'drizzle-orm'
import type { Db } from '../db/client'
import { sessions, users } from '../db/schema'
import { randomToken, sha256 } from '../lib/crypto'
import { forbidden, unauthorized } from '../lib/errors'

export interface Principal {
  userId: string
  email: string
  emailVerified: boolean
  /** How the caller authenticated. 'session' today; 'bearer' reserved for OIDC access tokens. */
  method: 'session' | 'bearer'
  sessionId?: string
}

/** Pluggable authenticator: returns a principal or null. OIDC bearer tokens slot in here later. */
export type Authenticator = (req: FastifyRequest) => Promise<Principal | null>

export const SESSION_COOKIE = 'rp_session'

export interface SessionOptions {
  ttlMs: number
  secure: boolean
}

export function sessionAuthenticator(db: Db): Authenticator {
  return async (req) => {
    const token = req.cookies?.[SESSION_COOKIE]
    if (!token) return null
    const row = await db
      .select({ sessionId: sessions.id, userId: users.id, email: users.email, verifiedAt: users.emailVerifiedAt })
      .from(sessions)
      .innerJoin(users, eq(users.id, sessions.userId))
      .where(and(eq(sessions.tokenHash, sha256(token)), isNull(sessions.revokedAt), gt(sessions.expiresAt, new Date())))
      .then((r) => r[0])
    if (!row) return null
    return { userId: row.userId, email: row.email, emailVerified: !!row.verifiedAt, method: 'session', sessionId: row.sessionId }
  }
}

export async function createSession(db: Db, reply: FastifyReply, req: FastifyRequest, userId: string, opts: SessionOptions) {
  const token = randomToken()
  const expiresAt = new Date(Date.now() + opts.ttlMs)
  await db.insert(sessions).values({
    userId, tokenHash: sha256(token), expiresAt, ip: req.ip, userAgent: req.headers['user-agent'] ?? null,
  })
  reply.setCookie(SESSION_COOKIE, token, {
    httpOnly: true, secure: opts.secure, sameSite: 'lax', path: '/', expires: expiresAt,
  })
}

export function clearSessionCookie(reply: FastifyReply, opts: SessionOptions) {
  reply.clearCookie(SESSION_COOKIE, { httpOnly: true, secure: opts.secure, sameSite: 'lax', path: '/' })
}

export function requireAuth(req: FastifyRequest): Principal {
  if (!req.principal) throw unauthorized()
  return req.principal
}

export function requireVerified(req: FastifyRequest): Principal {
  const p = requireAuth(req)
  if (!p.emailVerified) throw forbidden('Email address is not verified', 'EMAIL_NOT_VERIFIED')
  return p
}
