import { after, before, describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { eq } from 'drizzle-orm'
import type { FastifyInstance } from 'fastify'
import { runMigrations } from '../src/db/migrate'
import { seed } from '../src/db/seed'
import { createDb } from '../src/db/client'
import { buildApp } from '../src/app'
import { DevMailer } from '../src/lib/mailer'
import { applications, entitlements, users } from '../src/db/schema'

const url = process.env.DATABASE_URL
const skip = !url && 'DATABASE_URL not set'
const run = Math.random().toString(36).slice(2, 8)
const mail = (n: string) => `${n}-${run}@example.test`
const LIMITS = { signupPerHour: 1000, loginPerWindow: 1000, otpPerWindow: 1000, resendCooldownMs: 0 }

describe('B1 follow-ups (integration)', { skip }, () => {
  let app: FastifyInstance
  let close: () => Promise<void>
  let db: ReturnType<typeof createDb>['db']
  const mailer = new DevMailer(() => {})

  before(async () => {
    await runMigrations(url!)
    const c = createDb(url!)
    db = c.db
    await seed(db)
    // no `google` verifier: GOOGLE_CLIENT_ID unset
    app = buildApp({
      pingDb: async () => {},
      api: { db, mailer, appUrl: 'http://portal.test', session: { ttlMs: 3_600_000, secure: false }, limits: LIMITS },
    })
    close = async () => { await app.close(); await c.pool.end() }
  })
  after(async () => { await close?.() })

  type Res = Awaited<ReturnType<FastifyInstance['inject']>>
  const cookieOf = (res: Res) => ([] as string[]).concat(res.headers['set-cookie'] ?? []).find((c) => c.startsWith('rp_session='))?.split(';')[0]
  const call = (method: 'GET' | 'POST' | 'PATCH', path: string, body?: unknown, cookie?: string) =>
    app.inject({ method, url: path, payload: body as object, headers: { ...(cookie ? { cookie } : {}), 'x-reddie-csrf': '1' } })

  async function verifiedUser(name: string, extra: Record<string, unknown> = {}) {
    const email = mail(name)
    const s = await call('POST', '/v1/auth/signup', { name, email, password: 'password123', ...extra })
    assert.equal(s.statusCode, 201, s.body)
    const code = mailer.lastFor(email)!.data!.otp!
    assert.equal((await call('POST', '/v1/auth/verify-email', { email, code }, cookieOf(s))).statusCode, 200)
    return { email, cookie: cookieOf(s)!, id: s.json().user.id as string, body: s.json() }
  }

  test('signup stores full name, normalized phone and business name', async () => {
    const u = await verifiedUser('profile', { name: 'Budi Santoso', phone: '+62 812-3456-7890', businessName: 'Toko Budi' })
    assert.equal(u.body.user.phone, '+6281234567890')
    assert.equal(u.body.user.businessName, 'Toko Budi')
    const row = await db.select().from(users).where(eq(users.id, u.id)).then((r) => r[0]!)
    assert.equal(row.name, 'Budi Santoso')
    assert.equal(row.phone, '+6281234567890')
    assert.equal(row.businessName, 'Toko Budi')
    const me = (await call('GET', '/v1/me', undefined, u.cookie)).json()
    assert.equal(me.user.phone, '+6281234567890')
    assert.equal(me.user.businessName, 'Toko Budi')
  })

  test('signup phone is optional and validated', async () => {
    const noPhone = await verifiedUser('nophone')
    assert.equal(noPhone.body.user.phone, null)
    for (const phone of ['081234567890', '+0123456789', '+62abc', '+1234']) {
      const r = await call('POST', '/v1/auth/signup', { name: 'X', email: mail(`bad-${phone.length}-${Math.random()}`), password: 'password123', phone })
      assert.equal(r.statusCode, 400, `${phone}: ${r.body}`)
    }
  })

  test('org create/patch accepts display name', async () => {
    const u = await verifiedUser('orgdisplay')
    const r = await call('POST', '/v1/orgs', { name: 'PT Display', displayName: 'Display Store' }, u.cookie)
    assert.equal(r.statusCode, 201, r.body)
    const org = r.json().organization
    assert.equal(org.displayName, 'Display Store')
    const p = await call('PATCH', `/v1/orgs/${org.id}`, { displayName: 'Renamed' }, u.cookie)
    assert.equal(p.json().organization.displayName, 'Renamed')
    assert.equal((await call('GET', `/v1/orgs/${org.id}`, undefined, u.cookie)).json().organization.displayName, 'Renamed')
  })

  test('seat quota enforced on invite, accept and access change', async () => {
    const owner = await verifiedUser('seat-owner')
    const orgId = (await call('POST', '/v1/orgs', { name: 'Seat Org' }, owner.cookie)).json().organization.id as string
    const [erp] = await db.select({ id: applications.id }).from(applications).where(eq(applications.key, 'reddie-erp'))
    const [agent] = await db.select({ id: applications.id }).from(applications).where(eq(applications.key, 'reddie-agent'))
    // users: 2 seats; owner has no app access yet
    await db.insert(entitlements).values({ organizationId: orgId, applicationId: erp!.id, quotas: { users: 2 } })
    const invite = (email: string, ids: string[]) => call('POST', `/v1/orgs/${orgId}/invitations`, { email, applicationIds: ids }, owner.cookie)

    const a = await verifiedUser('seat-a')
    const b = await verifiedUser('seat-b')
    const c = await verifiedUser('seat-c')
    assert.equal((await invite(a.email, [erp!.id])).statusCode, 201)
    assert.equal((await invite(b.email, [erp!.id])).statusCode, 201)
    // 2 pending invites fill the quota
    const over = await invite(c.email, [erp!.id])
    assert.equal(over.statusCode, 409, over.body)
    assert.equal(over.json().error.code, 'QUOTA_EXCEEDED')
    assert.equal(over.json().error.details.limit, 2)
    // re-inviting the same email replaces its pending invite, so it does not double count
    assert.equal((await invite(b.email, [erp!.id])).statusCode, 201)
    // apps without a numeric seat quota are unlimited
    assert.equal((await invite(c.email, [agent!.id])).statusCode, 201)

    // accept a -> member with access (1 member + 1 pending = 2)
    const accept = (u: { email: string; cookie: string }) =>
      call('POST', '/v1/invitations/accept', { token: mailer.lastFor(u.email)!.data!.token }, u.cookie)
    assert.equal((await accept(a)).statusCode, 200)

    // owner granting self access exceeds quota
    const members = (await call('GET', `/v1/orgs/${orgId}/members`, undefined, owner.cookie)).json().members as { id: string; userId: string }[]
    const ownerMember = members.find((m) => m.userId === owner.id)!
    const grant = await call('PATCH', `/v1/orgs/${orgId}/members/${ownerMember.id}`, { applicationIds: [erp!.id] }, owner.cookie)
    assert.equal(grant.statusCode, 409, grant.body)
    assert.equal(grant.json().error.code, 'QUOTA_EXCEEDED')
    // member keeping existing access is fine (not a new seat)
    const aMember = members.find((m) => m.userId === a.id)!
    assert.equal((await call('PATCH', `/v1/orgs/${orgId}/members/${aMember.id}`, { applicationIds: [erp!.id, agent!.id] }, owner.cookie)).statusCode, 200)

    // quota shrinks to 1 after invite was issued: accepting b must fail
    await db.update(entitlements).set({ quotas: { users: 1 } }).where(eq(entitlements.organizationId, orgId))
    const bAccept = await accept(b)
    assert.equal(bAccept.statusCode, 409, bAccept.body)
    assert.equal(bAccept.json().error.code, 'QUOTA_EXCEEDED')

    // raise quota: b can accept now (invite was not consumed by the failed attempt)
    await db.update(entitlements).set({ quotas: { users: 3 } }).where(eq(entitlements.organizationId, orgId))
    assert.equal((await accept(b)).statusCode, 200)
    // 2 used of 3: owner may take the last seat
    assert.equal((await call('PATCH', `/v1/orgs/${orgId}/members/${ownerMember.id}`, { applicationIds: [erp!.id] }, owner.cookie)).statusCode, 200)
  })

  test('concurrent accepts at seat quota boundary never 500', async () => {
    const [erp] = await db.select({ id: applications.id }).from(applications).where(eq(applications.key, 'reddie-erp'))
    const accept = (u: { email: string; cookie: string }) =>
      call('POST', '/v1/invitations/accept', { token: mailer.lastFor(u.email)!.data!.token }, u.cookie)
    for (const i of [0, 1, 2, 3, 4]) {
      const owner = await verifiedUser(`race-owner-${i}`)
      const orgId = (await call('POST', '/v1/orgs', { name: `Race Org ${i}` }, owner.cookie)).json().organization.id as string
      await db.insert(entitlements).values({ organizationId: orgId, applicationId: erp!.id, quotas: { users: 2 } })
      const a = await verifiedUser(`race-a-${i}`)
      const b = await verifiedUser(`race-b-${i}`)
      for (const u of [a, b]) assert.equal((await call('POST', `/v1/orgs/${orgId}/invitations`, { email: u.email, applicationIds: [erp!.id] }, owner.cookie)).statusCode, 201)
      // quota 2 with 2 pending invites: both concurrent accepts fit, both must be 200 (never 500)
      const res = await Promise.all([accept(a), accept(b)])
      for (const r of res) assert.notEqual(r.statusCode, 500, r.body)
      assert.deepEqual(res.map((r) => r.statusCode), [200, 200], res.map((r) => r.body).join(' | '))
    }
  })

  test('google sign-in returns 503 GOOGLE_DISABLED when GOOGLE_CLIENT_ID unset', async () => {
    const r = await call('POST', '/v1/auth/google', { idToken: 'x'.repeat(20) })
    assert.equal(r.statusCode, 503)
    assert.equal(r.json().error.code, 'GOOGLE_DISABLED')
  })
})

describe('TRUST_PROXY', { skip }, () => {
  async function ipsFor(trustProxy: boolean) {
    const c = createDb(url!)
    const app = buildApp({
      pingDb: async () => {},
      api: { db: c.db, mailer: new DevMailer(() => {}), appUrl: 'http://x', session: { ttlMs: 1000, secure: false }, limits: { signupPerHour: 1 } },
    }, { trustProxy })
    try {
      const codes: number[] = []
      // two distinct forwarded clients, one request each
      for (const xff of ['203.0.113.1', '203.0.113.2']) {
        const r = await app.inject({ method: 'POST', url: '/v1/auth/signup', payload: { email: 'invalid' }, headers: { 'x-forwarded-for': xff } })
        codes.push(r.statusCode)
      }
      return codes
    } finally {
      await app.close(); await c.pool.end()
    }
  }

  test('enabled: rate limit keys on X-Forwarded-For client IP', async () => {
    assert.deepEqual(await ipsFor(true), [400, 400])
  })
  test('disabled (default): forwarded header ignored, proxy IP shared', async () => {
    assert.deepEqual(await ipsFor(false), [400, 429])
  })
})
