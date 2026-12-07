import type { FastifyInstance, FastifyRequest } from 'fastify'
import { and, desc, eq, gt, isNull, sql } from 'drizzle-orm'
import { z } from 'zod'
import { emailTokens, sessions, users } from '../db/schema'
import { audit } from '../lib/audit'
import { dummyVerify, hashPassword, otpCode, otpHash, randomToken, safeEqual, sha256, verifyPassword } from '../lib/crypto'
import { AppError, badRequest, conflict, parse, tooMany, unauthorized } from '../lib/errors'
import { clearSessionCookie, createSession, requireAuth } from '../auth/principal'
import type { ApiContext } from './context'

const email = z.email().max(254).transform((e) => e.trim().toLowerCase())
const password = z.string().min(8).max(200)
/** E.164-ish: optional separators (space, dash, dot, parens) stripped; must be +<country><number>, 8-15 digits. */
export const phone = z.string().trim().max(32).transform((s) => s.replace(/[\s\-.()]/g, ''))
  .refine((s) => /^\+[1-9]\d{7,14}$/.test(s), 'Phone must be in international format, e.g. +6281234567890')

const SignupBody = z.object({
  name: z.string().trim().min(1).max(200),
  email,
  password,
  phone: phone.optional(),
  businessName: z.string().trim().min(1).max(200).optional(),
})
const LoginBody = z.object({ email, password: z.string().min(1).max(200) })
const VerifyBody = z.object({ email, code: z.string().regex(/^\d{6}$/) })
const EmailBody = z.object({ email })
const ResetBody = z.object({ token: z.string().min(16).max(200), password })
const GoogleBody = z.object({ idToken: z.string().min(10) })

export const OTP_TTL_MS = 10 * 60_000
export const OTP_MAX_ATTEMPTS = 5
export const RESET_TTL_MS = 60 * 60_000

const findUserByEmail = (ctx: ApiContext, e: string) =>
  ctx.db.select().from(users).where(sql`lower(${users.email}) = ${e}`).then((r) => r[0])

async function issueOtp(ctx: ApiContext, user: { id: string; email: string }) {
  await ctx.db.update(emailTokens).set({ usedAt: new Date() })
    .where(and(eq(emailTokens.userId, user.id), eq(emailTokens.purpose, 'verify_email'), isNull(emailTokens.usedAt)))
  const id = crypto.randomUUID()
  const code = otpCode()
  await ctx.db.insert(emailTokens).values({
    id, userId: user.id, purpose: 'verify_email', tokenHash: otpHash(id, code), expiresAt: new Date(Date.now() + OTP_TTL_MS),
  })
  await ctx.mailer.send({
    to: user.email,
    subject: 'Kode verifikasi Reddie',
    text: `Kode verifikasi Anda: ${code}\nBerlaku 10 menit.`,
    data: { otp: code },
  })
}

export async function authRoutes(app: FastifyInstance, ctx: ApiContext) {
  const { db } = ctx
  const limit = (max: number, timeWindow: number) => ({ config: { rateLimit: { max, timeWindow } } })
  const ip = (req: FastifyRequest) => req.ip

  app.post('/v1/auth/signup', limit(ctx.limits.signupPerHour, 3_600_000), async (req, reply) => {
    const body = parse(SignupBody, req.body)
    if (await findUserByEmail(ctx, body.email)) throw conflict('Email is already registered, please log in', 'EMAIL_EXISTS')
    const [user] = await db.insert(users).values({
      email: body.email, name: body.name, phone: body.phone ?? null, businessName: body.businessName ?? null, passwordHash: await hashPassword(body.password),
    }).onConflictDoNothing().returning()
    if (!user) throw conflict('Email is already registered, please log in', 'EMAIL_EXISTS')
    await issueOtp(ctx, user)
    await audit(db, { action: 'auth.signup', actorUserId: user.id, targetType: 'user', targetId: user.id, ip: ip(req) })
    await createSession(db, reply, req, user.id, ctx.session)
    return reply.status(201).send({ user: { id: user.id, email: user.email, name: user.name, phone: user.phone, businessName: user.businessName, emailVerified: false } })
  })

  app.post('/v1/auth/verify-email', limit(ctx.limits.otpPerWindow, 15 * 60_000), async (req) => {
    const body = parse(VerifyBody, req.body)
    const user = await findUserByEmail(ctx, body.email)
    const invalid = () => new AppError(400, 'INVALID_OTP', 'Invalid or expired code')
    if (!user) throw invalid()
    // already verified: the code was consumed, so reuse fails (keeps verification single-success under races)
    if (user.emailVerifiedAt) throw invalid()
    const token = await db.select().from(emailTokens)
      .where(and(eq(emailTokens.userId, user.id), eq(emailTokens.purpose, 'verify_email'), isNull(emailTokens.usedAt), gt(emailTokens.expiresAt, new Date())))
      .orderBy(desc(emailTokens.createdAt)).limit(1).then((r) => r[0])
    if (!token) throw invalid()
    if (token.attempts >= OTP_MAX_ATTEMPTS) throw tooMany('Too many attempts, request a new code', 'OTP_LOCKED')
    if (!safeEqual(otpHash(token.id, body.code), token.tokenHash)) {
      const [t] = await db.update(emailTokens).set({ attempts: sql`${emailTokens.attempts} + 1` })
        .where(eq(emailTokens.id, token.id)).returning({ attempts: emailTokens.attempts })
      await audit(db, { action: 'auth.otp_failed', actorUserId: user.id, targetType: 'user', targetId: user.id, ip: ip(req), metadata: { attempts: t!.attempts } })
      if (t!.attempts >= OTP_MAX_ATTEMPTS) throw tooMany('Too many attempts, request a new code', 'OTP_LOCKED')
      throw invalid()
    }
    const now = new Date()
    await db.transaction(async (tx) => {
      const used = await tx.update(emailTokens).set({ usedAt: now })
        .where(and(eq(emailTokens.id, token.id), isNull(emailTokens.usedAt), gt(emailTokens.expiresAt, now)))
        .returning({ id: emailTokens.id }).then((r) => r[0])
      if (!used) throw invalid()
      await tx.update(users).set({ emailVerifiedAt: now }).where(eq(users.id, user.id))
      await audit(tx, { action: 'auth.email_verified', actorUserId: user.id, targetType: 'user', targetId: user.id, ip: ip(req) })
    })
    return { emailVerified: true }
  })

  app.post('/v1/auth/resend-otp', limit(ctx.limits.otpPerWindow, 15 * 60_000), async (req, reply) => {
    const body = parse(EmailBody, req.body)
    const user = await findUserByEmail(ctx, body.email)
    if (user && !user.emailVerifiedAt) {
      const last = await db.select({ createdAt: emailTokens.createdAt }).from(emailTokens)
        .where(and(eq(emailTokens.userId, user.id), eq(emailTokens.purpose, 'verify_email')))
        .orderBy(desc(emailTokens.createdAt)).limit(1).then((r) => r[0])
      if (last && Date.now() - last.createdAt.getTime() < ctx.limits.resendCooldownMs) {
        throw tooMany('Please wait before requesting another code', 'OTP_COOLDOWN')
      }
      await issueOtp(ctx, user)
    }
    return reply.status(204).send()
  })

  app.post('/v1/auth/login', limit(ctx.limits.loginPerWindow, 15 * 60_000), async (req, reply) => {
    const body = parse(LoginBody, req.body)
    const user = await findUserByEmail(ctx, body.email)
    if (!user?.passwordHash) {
      await dummyVerify(body.password)
      throw unauthorized('Invalid email or password', 'INVALID_CREDENTIALS')
    }
    if (!(await verifyPassword(user.passwordHash, body.password))) {
      await audit(db, { action: 'auth.login_failed', actorUserId: user.id, targetType: 'user', targetId: user.id, ip: ip(req) })
      throw unauthorized('Invalid email or password', 'INVALID_CREDENTIALS')
    }
    await createSession(db, reply, req, user.id, ctx.session)
    await audit(db, { action: 'auth.login', actorUserId: user.id, targetType: 'user', targetId: user.id, ip: ip(req), metadata: { method: 'password' } })
    return { user: { id: user.id, email: user.email, name: user.name, emailVerified: !!user.emailVerifiedAt } }
  })

  app.post('/v1/auth/google', limit(ctx.limits.loginPerWindow, 15 * 60_000), async (req, reply) => {
    if (!ctx.google) throw new AppError(503, 'GOOGLE_DISABLED', 'Google sign-in is not configured')
    const { idToken } = parse(GoogleBody, req.body)
    const g = await ctx.google.verify(idToken)
    const gEmail = g.email.trim().toLowerCase()
    let user = await db.select().from(users).where(eq(users.googleSub, g.sub)).then((r) => r[0])
    let action = 'auth.login'
    if (!user) {
      const byEmail = await findUserByEmail(ctx, gEmail)
      if (byEmail) {
        if (!g.emailVerified) throw conflict('Google email is not verified; log in with password', 'GOOGLE_EMAIL_UNVERIFIED')
        if (byEmail.googleSub) throw conflict('Account is linked to a different Google identity', 'GOOGLE_ALREADY_LINKED')
        ;[user] = await db.update(users).set({ googleSub: g.sub, emailVerifiedAt: byEmail.emailVerifiedAt ?? new Date() })
          .where(eq(users.id, byEmail.id)).returning()
        action = 'auth.google_linked'
      } else {
        ;[user] = await db.insert(users).values({
          email: gEmail, name: g.name ?? null, googleSub: g.sub, emailVerifiedAt: g.emailVerified ? new Date() : null,
        }).returning()
        action = 'auth.signup'
      }
    }
    const u = user!
    await createSession(db, reply, req, u.id, ctx.session)
    await audit(db, { action, actorUserId: u.id, targetType: 'user', targetId: u.id, ip: ip(req), metadata: { method: 'google' } })
    return reply.status(action === 'auth.signup' ? 201 : 200)
      .send({ user: { id: u.id, email: u.email, name: u.name, emailVerified: !!u.emailVerifiedAt } })
  })

  app.post('/v1/auth/logout', async (req, reply) => {
    const p = req.principal
    if (p?.sessionId) {
      await db.update(sessions).set({ revokedAt: new Date() }).where(eq(sessions.id, p.sessionId))
      await audit(db, { action: 'auth.logout', actorUserId: p.userId, targetType: 'user', targetId: p.userId, ip: ip(req) })
    }
    clearSessionCookie(reply, ctx.session)
    return reply.status(204).send()
  })

  app.post('/v1/auth/forgot-password', limit(ctx.limits.otpPerWindow, 15 * 60_000), async (req, reply) => {
    const body = parse(EmailBody, req.body)
    const user = await findUserByEmail(ctx, body.email)
    if (user) {
      await db.update(emailTokens).set({ usedAt: new Date() })
        .where(and(eq(emailTokens.userId, user.id), eq(emailTokens.purpose, 'reset_password'), isNull(emailTokens.usedAt)))
      const token = randomToken()
      await db.insert(emailTokens).values({
        userId: user.id, purpose: 'reset_password', tokenHash: sha256(token), expiresAt: new Date(Date.now() + RESET_TTL_MS),
      })
      const link = `${ctx.appUrl}/reset-password?token=${encodeURIComponent(token)}`
      await ctx.mailer.send({ to: user.email, subject: 'Atur ulang password Reddie', text: `Buka tautan ini (berlaku 1 jam):\n${link}`, data: { token, link } })
      await audit(db, { action: 'auth.password_reset_requested', actorUserId: user.id, targetType: 'user', targetId: user.id, ip: ip(req) })
    }
    return reply.status(204).send()
  })

  app.post('/v1/auth/reset-password', limit(ctx.limits.otpPerWindow, 15 * 60_000), async (req, reply) => {
    const body = parse(ResetBody, req.body)
    const hash = await hashPassword(body.password)
    const now = new Date()
    await db.transaction(async (tx) => {
      const token = await tx.update(emailTokens).set({ usedAt: now })
        .where(and(eq(emailTokens.tokenHash, sha256(body.token)), eq(emailTokens.purpose, 'reset_password'), isNull(emailTokens.usedAt), gt(emailTokens.expiresAt, now)))
        .returning().then((r) => r[0])
      if (!token) throw badRequest('Invalid or expired reset token', 'INVALID_TOKEN')
      await tx.update(users).set({ passwordHash: hash, emailVerifiedAt: sql`coalesce(${users.emailVerifiedAt}, ${now})` }).where(eq(users.id, token.userId))
      await tx.update(sessions).set({ revokedAt: now }).where(and(eq(sessions.userId, token.userId), isNull(sessions.revokedAt)))
      await audit(tx, { action: 'auth.password_reset', actorUserId: token.userId, targetType: 'user', targetId: token.userId, ip: ip(req) })
    })
    return reply.status(204).send()
  })

  app.get('/v1/me', async (req) => {
    const p = requireAuth(req)
    const u = await db.select().from(users).where(eq(users.id, p.userId)).then((r) => r[0]!)
    const orgs = await ctx.listOrgs(p.userId)
    return {
      user: {
        id: u.id, email: u.email, name: u.name, phone: u.phone, businessName: u.businessName, emailVerified: !!u.emailVerifiedAt,
        hasPassword: !!u.passwordHash, googleLinked: !!u.googleSub,
      },
      organizations: orgs,
    }
  })
}
