import { after, before, describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { and, eq } from 'drizzle-orm'
import { SignJWT, createLocalJWKSet, exportJWK, generateKeyPair } from 'jose'
import type { FastifyInstance } from 'fastify'
import { runMigrations } from '../src/db/migrate'
import { seed } from '../src/db/seed'
import { createDb } from '../src/db/client'
import { buildApp } from '../src/app'
import { DevMailer } from '../src/lib/mailer'
import { googleVerifier } from '../src/auth/google'
import { applications, auditLogs, emailTokens, invitations, members, users } from '../src/db/schema'

const url = process.env.DATABASE_URL
const skip = !url && 'DATABASE_URL not set'
const run = Math.random().toString(36).slice(2, 8)
const mail = (n: string) => `${n}-${run}@example.test`
const CLIENT_ID = 'test-client.apps.googleusercontent.com'

describe('auth + org API (integration)', { skip }, () => {
  let app: FastifyInstance
  let close: () => Promise<void>
  let db: ReturnType<typeof createDb>['db']
  const mailer = new DevMailer(() => {})
  let signGoogle: (claims: Record<string, unknown>) => Promise<string>

  before(async () => {
    await runMigrations(url!)
    const c = createDb(url!)
    db = c.db
    await seed(db)
    const { publicKey, privateKey } = await generateKeyPair('RS256')
    const jwk = { ...(await exportJWK(publicKey)), kid: 'k1', alg: 'RS256' }
    signGoogle = (claims) => new SignJWT(claims).setProtectedHeader({ alg: 'RS256', kid: 'k1' })
      .setIssuer('https://accounts.google.com').setAudience(CLIENT_ID).setIssuedAt().setExpirationTime('5m').sign(privateKey)
    app = buildApp({
      pingDb: async () => {},
      api: {
        db, mailer, appUrl: 'http://portal.test',
        google: googleVerifier(CLIENT_ID, createLocalJWKSet({ keys: [jwk] })),
        session: { ttlMs: 3_600_000, secure: false },
        limits: { signupPerHour: 1000, loginPerWindow: 1000, otpPerWindow: 1000, resendCooldownMs: 0 },
      },
    })
    close = async () => { await app.close(); await c.pool.end() }
  })
  after(async () => { await close?.() })

  type Res = Awaited<ReturnType<FastifyInstance['inject']>>
  const cookieOf = (res: Res) => {
    const raw = ([] as string[]).concat(res.headers['set-cookie'] ?? []).find((c) => c.startsWith('rp_session='))
    return raw ? raw.split(';')[0]! : undefined
  }
  const call = (method: 'GET' | 'POST' | 'PATCH' | 'DELETE', path: string, body?: unknown, cookie?: string, csrf = true) =>
    app.inject({
      method, url: path, payload: body as object,
      headers: { ...(cookie ? { cookie } : {}), ...(csrf ? { 'x-reddie-csrf': '1' } : {}) },
    })

  async function verifiedUser(name: string, password = 'password123') {
    const email = mail(name)
    const s = await call('POST', '/v1/auth/signup', { name, email, password })
    assert.equal(s.statusCode, 201, s.body)
    const code = mailer.lastFor(email)!.data!.otp!
    const v = await call('POST', '/v1/auth/verify-email', { email, code }, cookieOf(s))
    assert.equal(v.statusCode, 200, v.body)
    return { email, password, cookie: cookieOf(s)!, id: s.json().user.id as string }
  }

  test('billing routes use sessions, organization roles, and CSRF after merging auth', async () => {
    const owner = await verifiedUser('billing-owner')
    const outsider = await verifiedUser('billing-outsider')
    const created = await call('POST', '/v1/orgs', { name: 'Merged billing org' }, owner.cookie)
    assert.equal(created.statusCode, 201, created.body)
    const orgId = created.json().organization.id as string
    const path = `/v1/orgs/${orgId}/subscriptions`
    assert.equal((await call('GET', path, undefined, owner.cookie)).statusCode, 200)
    assert.equal((await call('GET', path)).statusCode, 401)
    assert.equal((await call('GET', path, undefined, outsider.cookie)).statusCode, 404)
    const forged = await app.inject({ method: 'GET', url: path, headers: {
      'x-dev-org-id': orgId, 'x-dev-user-id': owner.id,
    } })
    assert.equal(forged.statusCode, 401)
    const webhook = await call('POST', '/v1/webhooks/xendit', {}, undefined, false)
    assert.equal(webhook.statusCode, 401)
    assert.equal(webhook.json().error, 'invalid callback token')
    assert.equal((await call('POST', path, {}, owner.cookie, false)).json().error.code, 'CSRF_REQUIRED')
    await db.update(members).set({ role: 'member' }).where(and(eq(members.organizationId, orgId), eq(members.userId, owner.id)))
    assert.equal((await call('GET', path, undefined, owner.cookie)).json().error.code, 'INSUFFICIENT_ROLE')
  })

  test('signup -> OTP -> verified, duplicate email rejected', async () => {
    const email = mail('alice')
    const s = await call('POST', '/v1/auth/signup', { name: 'Alice', email, password: 'password123' })
    assert.equal(s.statusCode, 201)
    const cookie = cookieOf(s)!
    assert.match(String(s.headers['set-cookie']), /HttpOnly/i)
    assert.match(String(s.headers['set-cookie']), /SameSite=Lax/i)
    let me = await call('GET', '/v1/me', undefined, cookie)
    assert.equal(me.json().user.emailVerified, false)
    // unverified users cannot create orgs
    assert.equal((await call('POST', '/v1/orgs', { name: 'X' }, cookie)).json().error.code, 'EMAIL_NOT_VERIFIED')
    const code = mailer.lastFor(email)!.data!.otp!
    assert.match(code, /^\d{6}$/)
    assert.equal((await call('POST', '/v1/auth/verify-email', { email, code }, cookie)).statusCode, 200)
    me = await call('GET', '/v1/me', undefined, cookie)
    assert.equal(me.json().user.emailVerified, true)
    const dup = await call('POST', '/v1/auth/signup', { name: 'A', email: email.toUpperCase(), password: 'password123' })
    assert.equal(dup.statusCode, 409)
    assert.equal(dup.json().error.code, 'EMAIL_EXISTS')
    const bad = await call('POST', '/v1/auth/signup', { name: '', email: 'nope', password: 'x' })
    assert.equal(bad.statusCode, 400)
    assert.equal(bad.json().error.code, 'VALIDATION_ERROR')
    assert.ok(Array.isArray(bad.json().error.details))
  })

  test('wrong OTP locks after 5 attempts; resend issues a fresh code', async () => {
    const email = mail('bob')
    await call('POST', '/v1/auth/signup', { name: 'Bob', email, password: 'password123' })
    const code = mailer.lastFor(email)!.data!.otp!
    const wrong = code === '000000' ? '111111' : '000000'
    for (let i = 1; i <= 4; i++) {
      const r = await call('POST', '/v1/auth/verify-email', { email, code: wrong })
      assert.equal(r.json().error.code, 'INVALID_OTP')
    }
    assert.equal((await call('POST', '/v1/auth/verify-email', { email, code: wrong })).json().error.code, 'OTP_LOCKED')
    const locked = await call('POST', '/v1/auth/verify-email', { email, code })
    assert.equal(locked.statusCode, 429)
    assert.equal(locked.json().error.code, 'OTP_LOCKED')
    assert.equal((await call('POST', '/v1/auth/resend-otp', { email })).statusCode, 204)
    const fresh = mailer.lastFor(email)!.data!.otp!
    assert.equal((await call('POST', '/v1/auth/verify-email', { email, code: fresh })).statusCode, 200)
  })

  test('login / logout / CSRF header', async () => {
    const u = await verifiedUser('carol')
    const bad = await call('POST', '/v1/auth/login', { email: u.email, password: 'wrongpass' })
    assert.equal(bad.statusCode, 401)
    assert.equal(bad.json().error.code, 'INVALID_CREDENTIALS')
    const ok = await call('POST', '/v1/auth/login', { email: u.email, password: u.password })
    assert.equal(ok.statusCode, 200)
    const cookie = cookieOf(ok)!
    assert.equal((await call('GET', '/v1/me', undefined, cookie)).statusCode, 200)
    const noCsrf = await call('POST', '/v1/auth/logout', undefined, cookie, false)
    assert.equal(noCsrf.statusCode, 403)
    assert.equal(noCsrf.json().error.code, 'CSRF_REQUIRED')
    assert.equal((await call('POST', '/v1/auth/logout', undefined, cookie)).statusCode, 204)
    assert.equal((await call('GET', '/v1/me', undefined, cookie)).statusCode, 401)
    const logs = await db.select().from(auditLogs).where(eq(auditLogs.actorUserId, u.id))
    for (const a of ['auth.signup', 'auth.email_verified', 'auth.login', 'auth.login_failed', 'auth.logout']) {
      assert.ok(logs.some((l) => l.action === a), `missing audit ${a}`)
    }
  })

  test('google sign-in: links by verified email, then by sub; creates new user', async () => {
    const u = await verifiedUser('dave')
    const sub = `g-${run}-dave`
    const linked = await call('POST', '/v1/auth/google', { idToken: await signGoogle({ sub, email: u.email, email_verified: true }) })
    assert.equal(linked.statusCode, 200, linked.body)
    assert.equal(linked.json().user.id, u.id)
    const row = await db.select().from(users).where(eq(users.id, u.id)).then((r) => r[0]!)
    assert.equal(row.googleSub, sub)
    const again = await call('POST', '/v1/auth/google', { idToken: await signGoogle({ sub, email: 'changed@example.test', email_verified: true }) })
    assert.equal(again.json().user.id, u.id)
    const unverified = await call('POST', '/v1/auth/google', { idToken: await signGoogle({ sub: `g-${run}-x`, email: (await verifiedUser('erin')).email, email_verified: false }) })
    assert.equal(unverified.statusCode, 409)
    const fresh = await call('POST', '/v1/auth/google', { idToken: await signGoogle({ sub: `g-${run}-new`, email: mail('gnew'), email_verified: true, name: 'G' }) })
    assert.equal(fresh.statusCode, 201)
    assert.equal(fresh.json().user.emailVerified, true)
    const forged = await call('POST', '/v1/auth/google', { idToken: 'eyJhbGciOiJub25lIn0.eyJzdWIiOiJ4In0.' })
    assert.equal(forged.statusCode, 401)
  })

  test('forgot + reset password revokes sessions and token is single-use', async () => {
    const u = await verifiedUser('frank')
    assert.equal((await call('POST', '/v1/auth/forgot-password', { email: u.email })).statusCode, 204)
    assert.equal((await call('POST', '/v1/auth/forgot-password', { email: mail('nobody') })).statusCode, 204)
    const token = mailer.lastFor(u.email)!.data!.token!
    assert.equal((await call('POST', '/v1/auth/reset-password', { token, password: 'newpassword1' })).statusCode, 204)
    assert.equal((await call('POST', '/v1/auth/reset-password', { token, password: 'newpassword2' })).statusCode, 400)
    assert.equal((await call('GET', '/v1/me', undefined, u.cookie)).statusCode, 401)
    assert.equal((await call('POST', '/v1/auth/login', { email: u.email, password: u.password })).statusCode, 401)
    assert.equal((await call('POST', '/v1/auth/login', { email: u.email, password: 'newpassword1' })).statusCode, 200)
  })

  test('orgs, invitations, roles, last-owner protection', async () => {
    const owner = await verifiedUser('owner')
    const badNpwp = await call('POST', '/v1/orgs', { name: 'PT Satu', npwp: '123' }, owner.cookie)
    assert.equal(badNpwp.statusCode, 400)
    const created = await call('POST', '/v1/orgs', { name: 'PT Satu', npwp: '01.234.567.8-901.234', financeEmail: 'Fin@Satu.test' }, owner.cookie)
    assert.equal(created.statusCode, 201, created.body)
    const org = created.json().organization
    assert.equal(org.npwp, '012345678901234')
    assert.equal(created.json().role, 'owner')
    const list = await call('GET', '/v1/orgs', undefined, owner.cookie)
    assert.deepEqual(list.json().organizations.map((o: { id: string }) => o.id), [org.id])
    const patched = await call('PATCH', `/v1/orgs/${org.id}`, { legalName: 'PT Satu Jaya', billingAddress: 'Jl. Merdeka 1' }, owner.cookie)
    assert.equal(patched.json().organization.legalName, 'PT Satu Jaya')

    const [agent] = await db.select({ id: applications.id }).from(applications).limit(1)
    const member = await verifiedUser('member')
    const inv1 = await call('POST', `/v1/orgs/${org.id}/invitations`, { email: member.email, role: 'member', applicationIds: [agent!.id] }, owner.cookie)
    assert.equal(inv1.statusCode, 201, inv1.body)
    const oldToken = mailer.lastFor(member.email)!.data!.token!
    const renew = await call('POST', `/v1/orgs/${org.id}/invitations/${inv1.json().invitation.id}/renew`, undefined, owner.cookie)
    assert.equal(renew.statusCode, 200)
    const newToken = mailer.lastFor(member.email)!.data!.token!
    assert.notEqual(oldToken, newToken)
    assert.equal((await call('POST', '/v1/invitations/accept', { token: oldToken }, member.cookie)).json().error.code, 'INVALID_INVITATION')
    const stranger = await verifiedUser('stranger')
    assert.equal((await call('POST', '/v1/invitations/accept', { token: newToken }, stranger.cookie)).json().error.code, 'INVITE_EMAIL_MISMATCH')
    const acc = await call('POST', '/v1/invitations/accept', { token: newToken }, member.cookie)
    assert.equal(acc.statusCode, 200, acc.body)
    assert.deepEqual(acc.json().member.applicationIds, [agent!.id])
    const memberId = acc.json().member.id

    // member is forbidden on admin routes, but can read
    assert.equal((await call('GET', `/v1/orgs/${org.id}/members`, undefined, member.cookie)).statusCode, 200)
    for (const [m, p, b] of [
      ['PATCH', `/v1/orgs/${org.id}`, { name: 'hack' }],
      ['POST', `/v1/orgs/${org.id}/invitations`, { email: mail('x') }],
      ['GET', `/v1/orgs/${org.id}/invitations`, undefined],
      ['DELETE', `/v1/orgs/${org.id}/members/${memberId}`, undefined],
    ] as const) {
      const r = await call(m, p, b, member.cookie)
      assert.equal(r.statusCode, 403, `${m} ${p}`)
      assert.equal(r.json().error.code, 'INSUFFICIENT_ROLE')
    }
    // outsiders see 404
    assert.equal((await call('GET', `/v1/orgs/${org.id}`, undefined, stranger.cookie)).statusCode, 404)

    // last owner cannot be removed or demoted
    const members = (await call('GET', `/v1/orgs/${org.id}/members`, undefined, owner.cookie)).json().members
    const ownerMemberId = members.find((m: { role: string }) => m.role === 'owner').id
    assert.equal((await call('DELETE', `/v1/orgs/${org.id}/members/${ownerMemberId}`, undefined, owner.cookie)).json().error.code, 'LAST_OWNER')
    assert.equal((await call('PATCH', `/v1/orgs/${org.id}/members/${ownerMemberId}`, { role: 'admin' }, owner.cookie)).json().error.code, 'LAST_OWNER')

    // promote member to owner, then the original owner can step down
    const promo = await call('PATCH', `/v1/orgs/${org.id}/members/${memberId}`, { role: 'owner', applicationIds: [] }, owner.cookie)
    assert.equal(promo.statusCode, 200, promo.body)
    assert.equal((await call('DELETE', `/v1/orgs/${org.id}/members/${ownerMemberId}`, undefined, owner.cookie)).statusCode, 204)
    assert.equal((await call('GET', `/v1/orgs/${org.id}`, undefined, owner.cookie)).statusCode, 404)

    const audits = await db.select({ action: auditLogs.action }).from(auditLogs).where(eq(auditLogs.organizationId, org.id))
    for (const a of ['org.created', 'member.invited', 'member.invite_renewed', 'member.joined', 'member.updated', 'member.removed']) {
      assert.ok(audits.some((l) => l.action === a), `missing audit ${a}`)
    }
  })
  test('OTP expires', async () => {
    const email = mail('otpexp')
    const s = await call('POST', '/v1/auth/signup', { name: 'E', email, password: 'password123' })
    const id = s.json().user.id as string
    const code = mailer.lastFor(email)!.data!.otp!
    await db.update(emailTokens).set({ expiresAt: new Date(Date.now() - 1000) }).where(eq(emailTokens.userId, id))
    const r = await call('POST', '/v1/auth/verify-email', { email, code })
    assert.equal(r.statusCode, 400)
    assert.equal(r.json().error.code, 'INVALID_OTP')
  })

  test('OTP, reset and invite tokens are stored hashed', async () => {
    const u = await verifiedUser('hashed')
    await call('POST', '/v1/auth/forgot-password', { email: u.email })
    const token = mailer.lastFor(u.email)!.data!.token!
    const rows = await db.select().from(emailTokens).where(eq(emailTokens.userId, u.id))
    assert.ok(rows.length >= 2)
    for (const r of rows) assert.ok(!r.tokenHash.includes(token) && !/^\d{6}$/.test(r.tokenHash))
    const email = mail('hashed-otp')
    const s = await call('POST', '/v1/auth/signup', { name: 'H', email, password: 'password123' })
    const otp = mailer.lastFor(email)!.data!.otp!
    const otpRows = await db.select().from(emailTokens).where(eq(emailTokens.userId, s.json().user.id))
    assert.ok(otpRows.every((r) => r.tokenHash !== otp && !r.tokenHash.includes(otp)))
    const org = (await call('POST', '/v1/orgs', { name: 'PT Hash' }, u.cookie)).json().organization
    const inv = await call('POST', `/v1/orgs/${org.id}/invitations`, { email: mail('hinv'), role: 'member' }, u.cookie)
    const invToken = mailer.lastFor(mail('hinv'))!.data!.token!
    const row = await db.select().from(invitations).where(eq(invitations.id, inv.json().invitation.id)).then((r) => r[0]!)
    assert.notEqual(row.tokenHash, invToken)
    assert.ok(!row.tokenHash.includes(invToken))
  })

  test('concurrent reset with one token: exactly one succeeds', async () => {
    const u = await verifiedUser('race')
    await call('POST', '/v1/auth/forgot-password', { email: u.email })
    const token = mailer.lastFor(u.email)!.data!.token!
    const rs = await Promise.all([1, 2, 3, 4].map((i) => call('POST', '/v1/auth/reset-password', { token, password: `racepass${i}xx` })))
    const codes = rs.map((r) => r.statusCode).sort()
    assert.deepEqual(codes, [204, 400, 400, 400])
    for (const r of rs.filter((x) => x.statusCode === 400)) assert.equal(r.json().error.code, 'INVALID_TOKEN')
  })

  test('concurrent verify-email with one code: exactly one succeeds, verified once', async () => {
    const email = mail('vrace')
    const s = await call('POST', '/v1/auth/signup', { name: 'V', email, password: 'password123' })
    assert.equal(s.statusCode, 201, s.body)
    const id = s.json().user.id as string
    const code = mailer.lastFor(email)!.data!.otp!
    const rs = await Promise.all([1, 2, 3, 4].map(() => call('POST', '/v1/auth/verify-email', { email, code })))
    const codes = rs.map((r) => r.statusCode).sort()
    assert.deepEqual(codes, [200, 400, 400, 400], rs.map((r) => r.body).join('\n'))
    for (const r of rs.filter((x) => x.statusCode === 400)) assert.equal(r.json().error.code, 'INVALID_OTP')
    const u = await db.select().from(users).where(eq(users.id, id)).then((r) => r[0]!)
    assert.ok(u.emailVerifiedAt)
    const logs = await db.select().from(auditLogs).where(and(eq(auditLogs.actorUserId, id), eq(auditLogs.action, 'auth.email_verified')))
    assert.equal(logs.length, 1)
  })

  test('concurrent invitation accept with one token: exactly one member row', async () => {
    const owner = await verifiedUser('iro')
    const joiner = await verifiedUser('irj')
    const org = (await call('POST', '/v1/orgs', { name: 'PT Race' }, owner.cookie)).json().organization
    const inv = await call('POST', `/v1/orgs/${org.id}/invitations`, { email: joiner.email, role: 'member' }, owner.cookie)
    assert.equal(inv.statusCode, 201, inv.body)
    const token = mailer.lastFor(joiner.email)!.data!.token!
    const rs = await Promise.all([1, 2, 3, 4].map(() => call('POST', '/v1/invitations/accept', { token }, joiner.cookie)))
    const ok = rs.filter((r) => r.statusCode === 200)
    assert.equal(ok.length, 1, rs.map((r) => r.body).join('\n'))
    for (const r of rs.filter((x) => x.statusCode !== 200)) assert.ok(r.statusCode >= 400 && r.statusCode < 500, r.body)
    const rows = await db.select().from(members).where(and(eq(members.organizationId, org.id), eq(members.userId, joiner.id)))
    assert.equal(rows.length, 1)
  })

  test('admin cannot manage owner invites or owner roles; denied renew keeps link valid', async () => {
    const owner = await verifiedUser('o2')
    const admin = await verifiedUser('a2')
    const org = (await call('POST', '/v1/orgs', { name: 'PT Dua' }, owner.cookie)).json().organization
    await call('POST', `/v1/orgs/${org.id}/invitations`, { email: admin.email, role: 'admin' }, owner.cookie)
    assert.equal((await call('POST', '/v1/invitations/accept', { token: mailer.lastFor(admin.email)!.data!.token! }, admin.cookie)).statusCode, 200)
    const future = await verifiedUser('o2b')
    const inv = await call('POST', `/v1/orgs/${org.id}/invitations`, { email: future.email, role: 'owner' }, owner.cookie)
    assert.equal(inv.statusCode, 201, inv.body)
    const invId = inv.json().invitation.id
    const ownerToken = mailer.lastFor(future.email)!.data!.token!
    const before = await db.select().from(invitations).where(eq(invitations.id, invId)).then((r) => r[0]!)
    const auditCount = async () => (await db.select().from(auditLogs).where(and(eq(auditLogs.organizationId, org.id), eq(auditLogs.actorUserId, admin.id)))).length
    const auditsBefore = await auditCount()

    const created = await call('POST', `/v1/orgs/${org.id}/invitations`, { email: mail('x2'), role: 'owner' }, admin.cookie)
    assert.equal(created.statusCode, 403)
    assert.equal(created.json().error.code, 'OWNER_REQUIRED')
    const renew = await call('POST', `/v1/orgs/${org.id}/invitations/${invId}/renew`, undefined, admin.cookie)
    assert.equal(renew.statusCode, 403)
    assert.equal(renew.json().error.code, 'OWNER_REQUIRED')
    const revoke = await call('DELETE', `/v1/orgs/${org.id}/invitations/${invId}`, undefined, admin.cookie)
    assert.equal(revoke.statusCode, 403)
    const ownerMemberId = (await call('GET', `/v1/orgs/${org.id}/members`, undefined, owner.cookie)).json().members
      .find((m: { role: string }) => m.role === 'owner').id
    const adminMemberId = (await call('GET', `/v1/orgs/${org.id}/members`, undefined, owner.cookie)).json().members
      .find((m: { role: string }) => m.role === 'admin').id
    assert.equal((await call('PATCH', `/v1/orgs/${org.id}/members/${ownerMemberId}`, { role: 'member' }, admin.cookie)).statusCode, 403)
    assert.equal((await call('PATCH', `/v1/orgs/${org.id}/members/${adminMemberId}`, { role: 'owner' }, admin.cookie)).statusCode, 403)
    assert.equal((await call('DELETE', `/v1/orgs/${org.id}/members/${ownerMemberId}`, undefined, admin.cookie)).statusCode, 403)

    const after = await db.select().from(invitations).where(eq(invitations.id, invId)).then((r) => r[0]!)
    assert.equal(after.tokenHash, before.tokenHash)
    assert.equal(after.revokedAt, null)
    assert.equal(await auditCount(), auditsBefore)
    const acc = await call('POST', '/v1/invitations/accept', { token: ownerToken }, future.cookie)
    assert.equal(acc.statusCode, 200, acc.body)
    assert.equal(acc.json().member.role, 'owner')
  })
})

test('resend-otp is throttled by cooldown', { skip }, async () => {
  const c = createDb(url!)
  const mailer = new DevMailer(() => {})
  const app = buildApp({
    pingDb: async () => {},
    api: { db: c.db, mailer, appUrl: 'http://x', session: { ttlMs: 60_000, secure: false }, limits: { signupPerHour: 1000, otpPerWindow: 1000, resendCooldownMs: 60_000 } },
  })
  try {
    const email = `cool-${Math.random().toString(36).slice(2, 8)}@example.test`
    const s = await app.inject({ method: 'POST', url: '/v1/auth/signup', payload: { name: 'C', email, password: 'password123' } })
    assert.equal(s.statusCode, 201, s.body)
    const r = await app.inject({ method: 'POST', url: '/v1/auth/resend-otp', payload: { email }, headers: { 'x-reddie-csrf': '1' } })
    assert.equal(r.statusCode, 429)
    assert.equal(r.json().error.code, 'OTP_COOLDOWN')
  } finally {
    await app.close(); await c.pool.end()
  }
})

test('rate limit on signup returns RATE_LIMITED', { skip }, async () => {
  const c = createDb(url!)
  const app = buildApp({
    pingDb: async () => {},
    api: { db: c.db, mailer: new DevMailer(() => {}), appUrl: 'http://x', session: { ttlMs: 1000, secure: false }, limits: { signupPerHour: 2 } },
  })
  try {
    const codes: number[] = []
    for (let i = 0; i < 3; i++) {
      const r = await app.inject({ method: 'POST', url: '/v1/auth/signup', payload: { name: 'R', email: 'invalid' } })
      codes.push(r.statusCode)
      if (r.statusCode === 429) assert.equal(r.json().error.code, 'RATE_LIMITED')
    }
    assert.deepEqual(codes, [400, 400, 429])
  } finally {
    await app.close(); await c.pool.end()
  }
})
