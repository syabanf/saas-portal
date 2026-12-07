import type { FastifyInstance, FastifyRequest } from 'fastify'
import { and, eq, gt, inArray, isNull, sql } from 'drizzle-orm'
import { z } from 'zod'
import type { Db } from '../db/client'
import { MEMBER_ROLE_VALUES } from '../db/enums'
import { applications, entitlements, invitations, memberAppAccess, members, organizations, users } from '../db/schema'
import { audit } from '../lib/audit'
import { randomToken, sha256 } from '../lib/crypto'
import { AppError, badRequest, conflict, forbidden, notFound, parse } from '../lib/errors'
import { requireAuth, requireVerified } from '../auth/principal'
import type { ApiContext } from './context'

type Role = (typeof MEMBER_ROLE_VALUES)[number]
export const INVITE_TTL_MS = 7 * 24 * 3_600_000

/** NPWP: 15 digits (legacy XX.XXX.XXX.X-XXX.XXX) or 16 digits (NIK-based). Stored as digits only. */
export const npwp = z.string().trim().transform((s) => s.replace(/[.\-\s]/g, ''))
  .refine((s) => /^\d{15}$|^\d{16}$/.test(s), 'NPWP must be 15 or 16 digits')

const OrgProfile = z.object({
  name: z.string().trim().min(1).max(200),
  displayName: z.string().trim().min(1).max(200).nullish(),
  legalName: z.string().trim().max(300).nullish(),
  npwp: npwp.nullish(),
  billingAddress: z.string().trim().max(1000).nullish(),
  financeEmail: z.email().max(254).transform((e) => e.toLowerCase()).nullish(),
})
const OrgPatch = OrgProfile.partial().refine((o) => Object.keys(o).length > 0, 'Nothing to update')
const role = z.enum(MEMBER_ROLE_VALUES)
const appIds = z.array(z.uuid()).max(50).transform((a) => [...new Set(a)])
const InviteBody = z.object({ email: z.email().max(254).transform((e) => e.trim().toLowerCase()), role: role.default('member'), applicationIds: appIds.default([]) })
const MemberPatch = z.object({ role: role.optional(), applicationIds: appIds.optional() })
  .refine((o) => o.role !== undefined || o.applicationIds !== undefined, 'Nothing to update')
const AcceptBody = z.object({ token: z.string().min(16).max(200) })
const OrgParams = z.object({ orgId: z.uuid() })
const MemberParams = OrgParams.extend({ memberId: z.uuid() })
const InviteParams = OrgParams.extend({ invitationId: z.uuid() })

export interface OrgMembership { memberId: string; organizationId: string; role: Role; userId: string }

/** Role guard: caller must be a member of :orgId with one of `roles`. Non-members get 404 to avoid leaking org ids. */
export async function requireOrgRole(db: Db, req: FastifyRequest, orgId: string, roles: readonly Role[] = MEMBER_ROLE_VALUES): Promise<OrgMembership> {
  const p = requireAuth(req)
  const m = await db.select({ memberId: members.id, organizationId: members.organizationId, role: members.role, userId: members.userId })
    .from(members).where(and(eq(members.organizationId, orgId), eq(members.userId, p.userId))).then((r) => r[0])
  if (!m) throw notFound('Organization not found')
  if (!roles.includes(m.role)) throw forbidden('Insufficient role', 'INSUFFICIENT_ROLE')
  return m
}
const ADMIN: readonly Role[] = ['owner', 'admin']

export function listOrgsFor(db: Db) {
  return (userId: string) => db.select({ id: organizations.id, name: organizations.name, role: members.role, status: organizations.status })
    .from(members).innerJoin(organizations, eq(organizations.id, members.organizationId))
    .where(eq(members.userId, userId)).orderBy(organizations.createdAt)
}

const orgView = (o: typeof organizations.$inferSelect) => ({
  id: o.id, name: o.name, displayName: o.displayName, legalName: o.legalName, npwp: o.npwp, billingAddress: o.billingAddress,
  financeEmail: o.financeEmail, status: o.status, createdAt: o.createdAt,
})

type Tx = Parameters<Parameters<Db['transaction']>[0]>[0]

async function assertAppsExist(db: Db | Tx, ids: string[]) {
  if (!ids.length) return
  const found = await db.select({ id: applications.id }).from(applications).where(inArray(applications.id, ids))
  if (found.length !== ids.length) throw badRequest('Unknown application id', 'UNKNOWN_APPLICATION')
}

async function setAccess(tx: Tx, memberId: string, ids: string[]) {
  await tx.delete(memberAppAccess).where(eq(memberAppAccess.memberId, memberId))
  if (ids.length) await tx.insert(memberAppAccess).values(ids.map((applicationId) => ({ memberId, applicationId })))
}

/** Lock order: organizations row FIRST in every org-mutating transaction (prevents FK key-share -> update deadlocks). */
async function lockOrg(tx: Tx, orgId: string) {
  await tx.execute(sql`select id from organizations where id = ${orgId} for update`)
}

const RETRYABLE = new Set(['40P01', '40001']) // deadlock_detected, serialization_failure
const pgCode = (e: unknown): string | undefined => {
  for (let c: any = e; c; c = c.cause) if (typeof c.code === 'string' && RETRYABLE.has(c.code)) return c.code
  return undefined
}
/** Runs an org transaction, retrying once on deadlock/serialization failure; a second failure maps to 409, never 500. */
async function orgTx<T>(db: Db, fn: (tx: Tx) => Promise<T>): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try { return await db.transaction(fn) } catch (e) {
      if (!pgCode(e)) throw e
      if (attempt >= 1) throw new AppError(409, 'CONCURRENT_UPDATE', 'Concurrent update, please retry')
    }
  }
}

/** Entitlement quota key that caps members with access to an application (see catalog `users`). */
export const SEAT_QUOTA_KEY = 'users'

/**
 * Seat check: for each app being granted, members with access + open invitations + `adding` must fit the
 * org's numeric `users` quota. Non-numeric/absent quota = unlimited. Locks the org row to serialise grants.
 */
async function assertSeats(tx: Tx, orgId: string, appIds: string[], exclude: { invitationId?: string; inviteEmail?: string } = {}) {
  if (!appIds.length) return
  await lockOrg(tx, orgId) // no-op if already held
  const ents = await tx.select({ applicationId: entitlements.applicationId, quotas: entitlements.quotas }).from(entitlements)
    .where(and(eq(entitlements.organizationId, orgId), inArray(entitlements.applicationId, appIds)))
  for (const e of ents) {
    const limit = e.quotas[SEAT_QUOTA_KEY]
    if (typeof limit !== 'number') continue
    const [m] = await tx.select({ n: sql<number>`count(*)::int` }).from(memberAppAccess)
      .innerJoin(members, eq(members.id, memberAppAccess.memberId))
      .where(and(eq(members.organizationId, orgId), eq(memberAppAccess.applicationId, e.applicationId)))
    const [i] = await tx.select({ n: sql<number>`count(*)::int` }).from(invitations).where(and(
      eq(invitations.organizationId, orgId), isNull(invitations.acceptedAt), isNull(invitations.revokedAt), gt(invitations.expiresAt, new Date()),
      sql`${invitations.applicationIds} @> ${JSON.stringify([e.applicationId])}::jsonb`,
      exclude.invitationId ? sql`${invitations.id} <> ${exclude.invitationId}` : undefined,
      exclude.inviteEmail ? sql`lower(${invitations.email}) <> ${exclude.inviteEmail}` : undefined,
    ))
    const used = m!.n + i!.n
    if (used + 1 > limit) {
      throw new AppError(409, 'QUOTA_EXCEEDED', `Seat quota exceeded for application (${used}/${limit} used)`,
        { applicationId: e.applicationId, quotaKey: SEAT_QUOTA_KEY, limit, used })
    }
  }
}

/** Locks the org row so concurrent owner demotions/removals serialise, then counts owners. */
async function ownerCount(tx: Tx, orgId: string) {
  await lockOrg(tx, orgId)
  const r = await tx.select({ n: sql<number>`count(*)::int` }).from(members)
    .where(and(eq(members.organizationId, orgId), eq(members.role, 'owner')))
  return r[0]!.n
}

export async function orgRoutes(app: FastifyInstance, ctx: ApiContext) {
  const { db } = ctx

  app.post('/v1/orgs', async (req, reply) => {
    const p = requireVerified(req)
    const body = parse(OrgProfile, req.body)
    const org = await db.transaction(async (tx) => {
      const [o] = await tx.insert(organizations).values(body).returning()
      const [m] = await tx.insert(members).values({ organizationId: o!.id, userId: p.userId, role: 'owner' }).returning()
      await audit(tx, { action: 'org.created', actorUserId: p.userId, organizationId: o!.id, targetType: 'organization', targetId: o!.id, ip: req.ip })
      await audit(tx, { action: 'member.added', actorUserId: p.userId, organizationId: o!.id, targetType: 'member', targetId: m!.id, ip: req.ip, metadata: { role: 'owner' } })
      return o!
    })
    return reply.status(201).send({ organization: orgView(org), role: 'owner' })
  })

  app.get('/v1/orgs', async (req) => ({ organizations: await ctx.listOrgs(requireAuth(req).userId) }))

  app.get('/v1/orgs/:orgId', async (req) => {
    const { orgId } = parse(OrgParams, req.params)
    const m = await requireOrgRole(db, req, orgId)
    const o = await db.select().from(organizations).where(eq(organizations.id, orgId)).then((r) => r[0]!)
    return { organization: orgView(o), role: m.role }
  })

  app.patch('/v1/orgs/:orgId', async (req) => {
    const { orgId } = parse(OrgParams, req.params)
    const m = await requireOrgRole(db, req, orgId, ADMIN)
    const body = parse(OrgPatch, req.body)
    const [o] = await db.update(organizations).set(body).where(eq(organizations.id, orgId)).returning()
    await audit(db, { action: 'org.updated', actorUserId: m.userId, organizationId: orgId, targetType: 'organization', targetId: orgId, ip: req.ip, metadata: { fields: Object.keys(body) } })
    return { organization: orgView(o!) }
  })

  // ---------- members ----------
  app.get('/v1/orgs/:orgId/members', async (req) => {
    const { orgId } = parse(OrgParams, req.params)
    await requireOrgRole(db, req, orgId)
    const rows = await db.select({ id: members.id, userId: users.id, email: users.email, name: users.name, role: members.role, createdAt: members.createdAt })
      .from(members).innerJoin(users, eq(users.id, members.userId)).where(eq(members.organizationId, orgId)).orderBy(members.createdAt)
    const access = rows.length
      ? await db.select().from(memberAppAccess).where(inArray(memberAppAccess.memberId, rows.map((r) => r.id)))
      : []
    return { members: rows.map((r) => ({ ...r, applicationIds: access.filter((a) => a.memberId === r.id).map((a) => a.applicationId) })) }
  })

  app.patch('/v1/orgs/:orgId/members/:memberId', async (req) => {
    const { orgId, memberId } = parse(MemberParams, req.params)
    const actor = await requireOrgRole(db, req, orgId, ADMIN)
    const body = parse(MemberPatch, req.body)
    if (body.applicationIds) await assertAppsExist(db, body.applicationIds)
    const result = await orgTx(db, async (tx) => {
      await lockOrg(tx, orgId)
      const target = await tx.select().from(members).where(and(eq(members.id, memberId), eq(members.organizationId, orgId))).then((r) => r[0])
      if (!target) throw notFound('Member not found')
      if (body.role && body.role !== target.role) {
        if ((body.role === 'owner' || target.role === 'owner') && actor.role !== 'owner') throw forbidden('Only owners can grant or revoke owner', 'OWNER_REQUIRED')
        if (target.role === 'owner' && (await ownerCount(tx, orgId)) <= 1) throw conflict('Organization must keep at least one owner', 'LAST_OWNER')
        await tx.update(members).set({ role: body.role }).where(eq(members.id, memberId))
      }
      if (body.applicationIds) {
        const current = (await tx.select({ id: memberAppAccess.applicationId }).from(memberAppAccess)
          .where(eq(memberAppAccess.memberId, memberId))).map((a) => a.id)
        await assertSeats(tx, orgId, body.applicationIds.filter((a) => !current.includes(a)))
        await setAccess(tx, memberId, body.applicationIds)
      }
      await audit(tx, { action: 'member.updated', actorUserId: actor.userId, organizationId: orgId, targetType: 'member', targetId: memberId, ip: req.ip, metadata: { from: target.role, ...body } })
      return { id: memberId, role: body.role ?? target.role }
    })
    return { member: result }
  })

  app.delete('/v1/orgs/:orgId/members/:memberId', async (req, reply) => {
    const { orgId, memberId } = parse(MemberParams, req.params)
    const actor = await requireOrgRole(db, req, orgId, ADMIN)
    await orgTx(db, async (tx) => {
      await lockOrg(tx, orgId)
      const target = await tx.select().from(members).where(and(eq(members.id, memberId), eq(members.organizationId, orgId))).then((r) => r[0])
      if (!target) throw notFound('Member not found')
      if (target.role === 'owner') {
        if (actor.role !== 'owner') throw forbidden('Only owners can remove an owner', 'OWNER_REQUIRED')
        if ((await ownerCount(tx, orgId)) <= 1) throw conflict('Cannot remove the last owner', 'LAST_OWNER')
      }
      await tx.delete(members).where(eq(members.id, memberId))
      await audit(tx, { action: 'member.removed', actorUserId: actor.userId, organizationId: orgId, targetType: 'member', targetId: memberId, ip: req.ip, metadata: { userId: target.userId, role: target.role } })
    })
    return reply.status(204).send()
  })

  // ---------- invitations ----------
  const sendInvite = async (orgId: string, inv: { email: string; role: Role }, token: string) => {
    const org = await db.select({ name: organizations.name }).from(organizations).where(eq(organizations.id, orgId)).then((r) => r[0]!)
    const link = `${ctx.appUrl}/invite?token=${encodeURIComponent(token)}`
    await ctx.mailer.send({
      to: inv.email, subject: `Undangan bergabung ke ${org.name} di Reddie`,
      text: `Anda diundang sebagai ${inv.role}. Tautan berlaku 7 hari:\n${link}`, data: { token, link },
    })
  }
  const invView = (i: typeof invitations.$inferSelect) => ({
    id: i.id, email: i.email, role: i.role, applicationIds: i.applicationIds, expiresAt: i.expiresAt, createdAt: i.createdAt,
  })

  app.get('/v1/orgs/:orgId/invitations', async (req) => {
    const { orgId } = parse(OrgParams, req.params)
    await requireOrgRole(db, req, orgId, ADMIN)
    const rows = await db.select().from(invitations).where(and(eq(invitations.organizationId, orgId), isNull(invitations.acceptedAt), isNull(invitations.revokedAt)))
    return { invitations: rows.map(invView) }
  })

  app.post('/v1/orgs/:orgId/invitations', async (req, reply) => {
    const { orgId } = parse(OrgParams, req.params)
    const actor = await requireOrgRole(db, req, orgId, ADMIN)
    const body = parse(InviteBody, req.body)
    if (body.role === 'owner' && actor.role !== 'owner') throw forbidden('Only owners can invite owners', 'OWNER_REQUIRED')
    await assertAppsExist(db, body.applicationIds)
    const existing = await db.select({ id: members.id }).from(members).innerJoin(users, eq(users.id, members.userId))
      .where(and(eq(members.organizationId, orgId), sql`lower(${users.email}) = ${body.email}`)).then((r) => r[0])
    if (existing) throw conflict('User is already a member', 'ALREADY_MEMBER')
    const token = randomToken()
    const inv = await orgTx(db, async (tx) => {
      await lockOrg(tx, orgId)
      await assertSeats(tx, orgId, body.applicationIds, { inviteEmail: body.email })
      await tx.update(invitations).set({ revokedAt: new Date() }).where(and(
        eq(invitations.organizationId, orgId), sql`lower(${invitations.email}) = ${body.email}`, isNull(invitations.acceptedAt), isNull(invitations.revokedAt)))
      const [i] = await tx.insert(invitations).values({
        organizationId: orgId, email: body.email, role: body.role, applicationIds: body.applicationIds,
        tokenHash: sha256(token), invitedByUserId: actor.userId, expiresAt: new Date(Date.now() + INVITE_TTL_MS),
      }).returning()
      await audit(tx, { action: 'member.invited', actorUserId: actor.userId, organizationId: orgId, targetType: 'invitation', targetId: i!.id, ip: req.ip, metadata: { email: body.email, role: body.role, applicationIds: body.applicationIds } })
      return i!
    })
    await sendInvite(orgId, inv, token)
    return reply.status(201).send({ invitation: invView(inv) })
  })

  app.post('/v1/orgs/:orgId/invitations/:invitationId/renew', async (req) => {
    const { orgId, invitationId } = parse(InviteParams, req.params)
    const actor = await requireOrgRole(db, req, orgId, ADMIN)
    const open = and(eq(invitations.id, invitationId), eq(invitations.organizationId, orgId), isNull(invitations.acceptedAt), isNull(invitations.revokedAt))
    const existing = await db.select({ role: invitations.role }).from(invitations).where(open).then((r) => r[0])
    if (!existing) throw notFound('Invitation not found')
    if (existing.role === 'owner' && actor.role !== 'owner') throw forbidden('Only owners can renew owner invitations', 'OWNER_REQUIRED')
    const token = randomToken()
    const roleGuard = actor.role === 'owner' ? open : and(open, sql`${invitations.role} <> 'owner'`)
    const [inv] = await db.update(invitations).set({ tokenHash: sha256(token), expiresAt: new Date(Date.now() + INVITE_TTL_MS) })
      .where(roleGuard).returning()
    if (!inv) throw notFound('Invitation not found')
    await audit(db, { action: 'member.invite_renewed', actorUserId: actor.userId, organizationId: orgId, targetType: 'invitation', targetId: inv.id, ip: req.ip })
    await sendInvite(orgId, inv, token)
    return { invitation: invView(inv) }
  })

  app.delete('/v1/orgs/:orgId/invitations/:invitationId', async (req, reply) => {
    const { orgId, invitationId } = parse(InviteParams, req.params)
    const actor = await requireOrgRole(db, req, orgId, ADMIN)
    const open = and(eq(invitations.id, invitationId), eq(invitations.organizationId, orgId), isNull(invitations.acceptedAt), isNull(invitations.revokedAt))
    const existing = await db.select({ role: invitations.role }).from(invitations).where(open).then((r) => r[0])
    if (!existing) throw notFound('Invitation not found')
    if (existing.role === 'owner' && actor.role !== 'owner') throw forbidden('Only owners can revoke owner invitations', 'OWNER_REQUIRED')
    const roleGuard = actor.role === 'owner' ? open : and(open, sql`${invitations.role} <> 'owner'`)
    const [inv] = await db.update(invitations).set({ revokedAt: new Date() }).where(roleGuard).returning({ id: invitations.id })
    if (!inv) throw notFound('Invitation not found')
    await audit(db, { action: 'member.invite_revoked', actorUserId: actor.userId, organizationId: orgId, targetType: 'invitation', targetId: inv.id, ip: req.ip })
    return reply.status(204).send()
  })

  app.post('/v1/invitations/accept', async (req) => {
    const p = requireVerified(req)
    const { token } = parse(AcceptBody, req.body)
    const tokenHash = sha256(token)
    const target = await db.select({ organizationId: invitations.organizationId }).from(invitations)
      .where(eq(invitations.tokenHash, tokenHash)).then((r) => r[0])
    if (!target) throw new AppError(400, 'INVALID_INVITATION', 'Invitation is invalid or expired')
    return orgTx(db, async (tx) => {
      await lockOrg(tx, target.organizationId)
      const inv = await tx.select().from(invitations).where(and(eq(invitations.organizationId, target.organizationId),
        eq(invitations.tokenHash, tokenHash), isNull(invitations.acceptedAt), isNull(invitations.revokedAt), gt(invitations.expiresAt, new Date()),
      )).for('update').then((r) => r[0])
      if (!inv) throw new AppError(400, 'INVALID_INVITATION', 'Invitation is invalid or expired')
      if (inv.email.toLowerCase() !== p.email.toLowerCase()) throw forbidden('Invitation was sent to a different email', 'INVITE_EMAIL_MISMATCH')
      const dup = await tx.select({ id: members.id }).from(members)
        .where(and(eq(members.organizationId, inv.organizationId), eq(members.userId, p.userId))).then((r) => r[0])
      if (dup) throw conflict('Already a member of this organization', 'ALREADY_MEMBER')
      const consumed = await tx.update(invitations).set({ acceptedAt: new Date() })
        .where(and(eq(invitations.id, inv.id), isNull(invitations.acceptedAt), isNull(invitations.revokedAt), gt(invitations.expiresAt, new Date())))
        .returning({ id: invitations.id }).then((r) => r[0])
      if (!consumed) throw new AppError(400, 'INVALID_INVITATION', 'Invitation is invalid or expired')
      const [m] = await tx.insert(members).values({ organizationId: inv.organizationId, userId: p.userId, role: inv.role }).returning()
      const ids = inv.applicationIds.length
        ? (await tx.select({ id: applications.id }).from(applications).where(inArray(applications.id, inv.applicationIds))).map((a) => a.id)
        : []
      await assertSeats(tx, inv.organizationId, ids, { invitationId: inv.id })
      await setAccess(tx, m!.id, ids)
      await audit(tx, { action: 'member.joined', actorUserId: p.userId, organizationId: inv.organizationId, targetType: 'member', targetId: m!.id, ip: req.ip, metadata: { invitationId: inv.id, role: inv.role } })
      return { organizationId: inv.organizationId, member: { id: m!.id, role: m!.role, applicationIds: ids } }
    })
  })
}
