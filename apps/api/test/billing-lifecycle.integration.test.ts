import { test } from 'node:test'
import assert from 'node:assert/strict'
import { and, eq, sql } from 'drizzle-orm'
import { buildApp } from '../src/app'
import {
  billingTick,
  issueInvoice,
  loadDunningPolicy,
  reconcileEntitlements,
} from '../src/billing/service'
import { periodEnd as calculatePeriodEnd } from '../src/billing/state-machine'
import { createDb } from '../src/db/client'
import { runMigrations } from '../src/db/migrate'
import { seed } from '../src/db/seed'
import {
  entitlements,
  invoiceLines,
  invoices,
  organizations,
  outboxEvents,
  payments,
  plans,
  settings,
  subscriptions,
} from '../src/db/schema'

const url = process.env.DATABASE_URL
test(
  'bundle checkout credits covered subscription and refreshes entitlements after payment',
  { skip: !url && 'DATABASE_URL not set' },
  async () => {
    await runMigrations(url!)
    const { db, pool } = createDb(url!)
    await seed(db)
    const now = new Date('2026-12-07T12:00:00Z')
    const [org] = await db
      .insert(organizations)
      .values({ name: `billing-test-${crypto.randomUUID()}` })
      .returning()
    const [bundle] = await db
      .select()
      .from(plans)
      .where(eq(plans.code, 'bundle-agent-erp'))
      .limit(1)
    const [erpPro] = await db.select().from(plans).where(eq(plans.code, 'erp-pro')).limit(1)
    const previousStart = new Date(now.getTime() - 15 * 86_400_000)
    const previousEnd = new Date(now.getTime() + 15 * 86_400_000)
    const [covered] = await db
      .insert(subscriptions)
      .values({
        organizationId: org!.id,
        planId: erpPro!.id,
        status: 'active',
        billingPeriod: 'monthly',
        currentPeriodStart: previousStart,
        currentPeriodEnd: previousEnd,
      })
      .returning()
    const [bundleSub] = await db
      .insert(subscriptions)
      .values({
        organizationId: org!.id,
        planId: bundle!.id,
        status: 'draft',
        billingPeriod: 'monthly',
        currentPeriodStart: now,
        currentPeriodEnd: new Date(now.getTime() + 30 * 86_400_000),
      })
      .returning()
    const invoice = await issueInvoice(db, {
      organizationId: org!.id,
      subscriptionId: bundleSub!.id,
      periodStart: now,
      periodEnd: bundleSub!.currentPeriodEnd!,
      dueAt: now,
      now,
    })
    const lines = await db.select().from(invoiceLines).where(eq(invoiceLines.invoiceId, invoice.id))
    assert.ok(lines.some((line) => line.amountIdr < 0 && line.description.includes(covered!.id)))

    const callbackToken = `test-${crypto.randomUUID()}`
    await db
      .insert(settings)
      .values({ key: 'xendit_callback_token', value: callbackToken })
      .onConflictDoUpdate({ target: settings.key, set: { value: callbackToken } })
    const externalId = `rp-${invoice.id}`
    await db
      .insert(payments)
      .values({ invoiceId: invoice.id, externalId, amountIdr: invoice.totalIdr, method: 'qris' })
    await db.transaction(async (tx) => reconcileEntitlements(tx, org!.id))
    const app = buildApp({
      pingDb: async () => {},
      db,
      requireOrgAdmin: () => ({ userId: 'billing-test' }),
    })
    try {
      const response = await app.inject({
        method: 'POST',
        url: '/v1/webhooks/xendit',
        headers: { 'x-callback-token': callbackToken },
        payload: { external_id: externalId, status: 'PAID', amount: invoice.totalIdr },
      })
      assert.equal(response.statusCode, 200, response.body)
      const [paidBundle] = await db
        .select()
        .from(subscriptions)
        .where(eq(subscriptions.id, bundleSub!.id))
        .limit(1)
      const [replaced] = await db
        .select()
        .from(subscriptions)
        .where(eq(subscriptions.id, covered!.id))
        .limit(1)
      assert.equal(paidBundle!.status, 'active')
      assert.equal(replaced!.status, 'cancelled')
      const quotaRows = await db
        .select()
        .from(entitlements)
        .where(eq(entitlements.organizationId, org!.id))
      assert.equal(quotaRows.length, 2)
      assert.ok(quotaRows.every((entry) => entry.version >= 1))
      const replay = await app.inject({
        method: 'POST',
        url: '/v1/webhooks/xendit',
        headers: { 'x-callback-token': callbackToken },
        payload: { external_id: externalId, status: 'PAID', amount: invoice.totalIdr },
      })
      assert.deepEqual(replay.json(), { ignored: true })
    } finally {
      await app.close()
      await db.execute(sql`delete from settings where key = 'xendit_callback_token'`)
      await db.delete(payments).where(eq(payments.invoiceId, invoice.id))
      await db.delete(invoices).where(eq(invoices.id, invoice.id))
      await db.delete(subscriptions).where(and(eq(subscriptions.organizationId, org!.id)))
      await db.delete(organizations).where(eq(organizations.id, org!.id))
      await pool.end()
    }
  },
)

test(
  'trial day-five invoice is idempotent and unpaid trial expires after read-only window',
  { skip: !url && 'DATABASE_URL not set' },
  async () => {
    await runMigrations(url!)
    const { db, pool } = createDb(url!)
    await seed(db)
    const start = new Date('2026-11-01T00:00:00Z')
    const trialEnd = new Date(start.getTime() + 7 * 86_400_000)
    const [org] = await db
      .insert(organizations)
      .values({ name: `trial-test-${crypto.randomUUID()}` })
      .returning()
    const [plan] = await db.select().from(plans).where(eq(plans.code, 'agent-starter')).limit(1)
    const [sub] = await db
      .insert(subscriptions)
      .values({
        organizationId: org!.id,
        planId: plan!.id,
        status: 'trial',
        billingPeriod: 'monthly',
        currentPeriodStart: start,
        currentPeriodEnd: trialEnd,
        trialEndsAt: trialEnd,
      })
      .returning()
    try {
      const dayFive = new Date(start.getTime() + 5 * 86_400_000)
      await billingTick(db, dayFive)
      await billingTick(db, dayFive)
      let trialInvoices = await db
        .select()
        .from(invoices)
        .where(eq(invoices.subscriptionId, sub!.id))
      assert.equal(trialInvoices.length, 1)
      assert.equal(trialInvoices[0]!.dueAt!.getTime(), trialEnd.getTime())
      await billingTick(db, trialEnd)
      let [state] = await db
        .select()
        .from(subscriptions)
        .where(eq(subscriptions.id, sub!.id))
        .limit(1)
      assert.equal(state!.status, 'suspended')
      await billingTick(db, new Date(trialEnd.getTime() + 7 * 86_400_000))
      ;[state] = await db.select().from(subscriptions).where(eq(subscriptions.id, sub!.id)).limit(1)
      assert.equal(state!.status, 'expired')
    } finally {
      await db.delete(invoices).where(eq(invoices.subscriptionId, sub!.id))
      await db.delete(subscriptions).where(eq(subscriptions.id, sub!.id))
      await db.delete(organizations).where(eq(organizations.id, org!.id))
      await pool.end()
    }
  },
)

test(
  'unpaid invoice advances through past due, grace, suspended and expired',
  { skip: !url && 'DATABASE_URL not set' },
  async () => {
    await runMigrations(url!)
    const { db, pool } = createDb(url!)
    await seed(db)
    const dueAt = new Date('2026-10-01T00:00:00Z')
    const [org] = await db
      .insert(organizations)
      .values({ name: `dunning-test-${crypto.randomUUID()}` })
      .returning()
    const [plan] = await db.select().from(plans).where(eq(plans.code, 'agent-starter')).limit(1)
    const [sub] = await db
      .insert(subscriptions)
      .values({
        organizationId: org!.id,
        planId: plan!.id,
        status: 'active',
        billingPeriod: 'monthly',
        currentPeriodStart: dueAt,
        currentPeriodEnd: new Date(dueAt.getTime() + 60 * 86_400_000),
      })
      .returning()
    const [invoice] = await db
      .insert(invoices)
      .values({
        organizationId: org!.id,
        subscriptionId: sub!.id,
        status: 'open',
        dppIdr: 100,
        ppnIdr: 11,
        totalIdr: 111,
        dueAt,
      })
      .returning()
    try {
      for (const [days, expected] of [
        [0, 'past_due'],
        [3, 'grace_period'],
        [7, 'suspended'],
        [30, 'expired'],
      ] as const) {
        await billingTick(db, new Date(dueAt.getTime() + days * 86_400_000))
        const [state] = await db
          .select()
          .from(subscriptions)
          .where(eq(subscriptions.id, sub!.id))
          .limit(1)
        assert.equal(state!.status, expected)
      }
    } finally {
      await db.delete(invoices).where(eq(invoices.id, invoice!.id))
      await db.delete(subscriptions).where(eq(subscriptions.id, sub!.id))
      await db.delete(organizations).where(eq(organizations.id, org!.id))
      await pool.end()
    }
  },
)

test(
  'upgrade is prorated, numbered and only takes effect after payment',
  { skip: !url && 'DATABASE_URL not set' },
  async () => {
    await runMigrations(url!)
    const { db, pool } = createDb(url!)
    await seed(db)
    const [org] = await db
      .insert(organizations)
      .values({ name: `upgrade-test-${crypto.randomUUID()}` })
      .returning()
    const [starter] = await db.select().from(plans).where(eq(plans.code, 'agent-starter')).limit(1)
    const [pro] = await db.select().from(plans).where(eq(plans.code, 'agent-pro')).limit(1)
    const now = new Date()
    const periodStart = new Date(now.getTime() - 10 * 86_400_000)
    const periodEnd = new Date(now.getTime() + 20 * 86_400_000)
    const [sub] = await db
      .insert(subscriptions)
      .values({
        organizationId: org!.id,
        planId: starter!.id,
        status: 'active',
        billingPeriod: 'monthly',
        currentPeriodStart: periodStart,
        currentPeriodEnd: periodEnd,
      })
      .returning()
    const callbackToken = `upgrade-test-${crypto.randomUUID()}`
    await db
      .insert(settings)
      .values({ key: 'xendit_callback_token', value: callbackToken })
      .onConflictDoUpdate({ target: settings.key, set: { value: callbackToken } })
    const app = buildApp({
      pingDb: async () => {},
      db,
      requireOrgAdmin: () => ({ userId: 'billing-test' }),
    })
    let invoiceId = ''
    try {
      const response = await app.inject({
        method: 'POST',
        url: `/v1/orgs/${org!.id}/subscriptions/${sub!.id}/upgrade`,
        payload: { planId: pro!.id },
      })
      assert.equal(response.statusCode, 201, response.body)
      const result = response.json() as {
        invoice: { id: string; number: string; dppIdr: number }
        prorataIdr: number
      }
      invoiceId = result.invoice.id
      assert.match(result.invoice.number, /^INV-\d{4}-\d{5}$/)
      assert.ok(result.prorataIdr > 0 && result.prorataIdr < 1_000_000)
      let [state] = await db
        .select()
        .from(subscriptions)
        .where(eq(subscriptions.id, sub!.id))
        .limit(1)
      assert.equal(state!.planId, starter!.id)

      const externalId = `rp-${invoiceId}`
      await db.insert(payments).values({
        invoiceId,
        externalId,
        amountIdr: result.invoice.dppIdr + Math.round(result.invoice.dppIdr * 0.11),
        method: 'qris',
      })
      const paid = await app.inject({
        method: 'POST',
        url: '/v1/webhooks/xendit',
        headers: { 'x-callback-token': callbackToken },
        payload: {
          external_id: externalId,
          status: 'PAID',
          amount: result.invoice.dppIdr + Math.round(result.invoice.dppIdr * 0.11),
        },
      })
      assert.equal(paid.statusCode, 200, paid.body)
      ;[state] = await db.select().from(subscriptions).where(eq(subscriptions.id, sub!.id)).limit(1)
      assert.equal(state!.planId, pro!.id)
      assert.equal(state!.currentPeriodStart!.getTime(), periodStart.getTime())
      assert.equal(state!.currentPeriodEnd!.getTime(), periodEnd.getTime())
    } finally {
      await app.close()
      await db.execute(sql`delete from settings where key = 'xendit_callback_token'`)
      if (invoiceId) {
        await db.delete(payments).where(eq(payments.invoiceId, invoiceId))
        await db.delete(invoices).where(eq(invoices.id, invoiceId))
      }
      await db.delete(subscriptions).where(eq(subscriptions.id, sub!.id))
      await db.delete(organizations).where(eq(organizations.id, org!.id))
      await pool.end()
    }
  },
)

test(
  'scheduled downgrade stays pending through invoice issuance and applies only after payment',
  { skip: !url && 'DATABASE_URL not set' },
  async () => {
    await runMigrations(url!)
    const { db, pool } = createDb(url!)
    await seed(db)
    const [org] = await db
      .insert(organizations)
      .values({ name: `scheduled-test-${crypto.randomUUID()}` })
      .returning()
    const [pro] = await db.select().from(plans).where(eq(plans.code, 'agent-pro')).limit(1)
    const [starter] = await db.select().from(plans).where(eq(plans.code, 'agent-starter')).limit(1)
    const now = new Date()
    const periodStart = new Date(now.getTime() - 25 * 86_400_000)
    const periodEnd = new Date(now.getTime() + 5 * 86_400_000)
    const [sub] = await db
      .insert(subscriptions)
      .values({
        organizationId: org!.id,
        planId: pro!.id,
        status: 'active',
        billingPeriod: 'monthly',
        currentPeriodStart: periodStart,
        currentPeriodEnd: periodEnd,
        scheduledChange: { planId: starter!.id, effectiveAt: periodEnd.toISOString() },
      })
      .returning()
    const callbackToken = `scheduled-test-${crypto.randomUUID()}`
    await db
      .insert(settings)
      .values({ key: 'xendit_callback_token', value: callbackToken })
      .onConflictDoUpdate({ target: settings.key, set: { value: callbackToken } })
    const app = buildApp({
      pingDb: async () => {},
      db,
      requireOrgAdmin: () => ({ userId: 'billing-test' }),
    })
    let invoiceId = ''
    try {
      await billingTick(db, now)
      let [state] = await db
        .select()
        .from(subscriptions)
        .where(eq(subscriptions.id, sub!.id))
        .limit(1)
      assert.equal(state!.planId, pro!.id)
      assert.ok(state!.scheduledChange)
      const [invoice] = await db
        .select()
        .from(invoices)
        .where(eq(invoices.subscriptionId, sub!.id))
        .limit(1)
      assert.ok(invoice)
      invoiceId = invoice!.id
      const [line] = await db
        .select()
        .from(invoiceLines)
        .where(eq(invoiceLines.invoiceId, invoiceId))
        .limit(1)
      assert.equal(line!.planId, starter!.id)
      assert.equal(
        invoice!.periodEnd!.getTime(),
        calculatePeriodEnd(periodEnd, 'monthly').getTime(),
      )

      await db.insert(payments).values({
        invoiceId,
        externalId: `rp-${invoiceId}`,
        amountIdr: invoice!.totalIdr,
        method: 'qris',
      })
      const paid = await app.inject({
        method: 'POST',
        url: '/v1/webhooks/xendit',
        headers: { 'x-callback-token': callbackToken },
        payload: { external_id: `rp-${invoiceId}`, status: 'PAID', amount: invoice!.totalIdr },
      })
      assert.equal(paid.statusCode, 200, paid.body)
      // Regression: early payment must NOT apply the scheduled downgrade or roll the period.
      ;[state] = await db.select().from(subscriptions).where(eq(subscriptions.id, sub!.id)).limit(1)
      assert.equal(state!.planId, pro!.id)
      assert.ok(state!.scheduledChange)
      assert.equal(state!.currentPeriodEnd!.getTime(), periodEnd.getTime())
      await billingTick(db, new Date(periodEnd.getTime() - 60_000))
      ;[state] = await db.select().from(subscriptions).where(eq(subscriptions.id, sub!.id)).limit(1)
      assert.equal(state!.planId, pro!.id)
      // Period end reached: billingTick rolls the period and applies the change.
      await billingTick(db, new Date(periodEnd.getTime() + 60_000))
      ;[state] = await db.select().from(subscriptions).where(eq(subscriptions.id, sub!.id)).limit(1)
      assert.equal(state!.planId, starter!.id)
      assert.equal(state!.scheduledChange, null)
      assert.equal(state!.currentPeriodStart!.getTime(), periodEnd.getTime())
      assert.equal(state!.currentPeriodEnd!.getTime(), invoice!.periodEnd!.getTime())
    } finally {
      await app.close()
      await db.execute(sql`delete from settings where key = 'xendit_callback_token'`)
      if (invoiceId) {
        await db.delete(payments).where(eq(payments.invoiceId, invoiceId))
        await db.delete(invoices).where(eq(invoices.id, invoiceId))
      }
      await db.delete(subscriptions).where(eq(subscriptions.id, sub!.id))
      await db.delete(organizations).where(eq(organizations.id, org!.id))
      await pool.end()
    }
  },
)

test(
  'bundle activation cancels every covered subscription even when credit exceeds bundle price',
  { skip: !url && 'DATABASE_URL not set' },
  async () => {
    await runMigrations(url!)
    const { db, pool } = createDb(url!)
    await seed(db)
    const now = new Date('2026-12-07T12:00:00Z')
    const [org] = await db
      .insert(organizations)
      .values({ name: `bundle-credit-${crypto.randomUUID()}` })
      .returning()
    const [bundle] = await db
      .select()
      .from(plans)
      .where(eq(plans.code, 'bundle-agent-erp'))
      .limit(1)
    const [erpPro] = await db.select().from(plans).where(eq(plans.code, 'erp-pro')).limit(1)
    const [agentPro] = await db
      .select()
      .from(plans)
      .where(eq(plans.code, 'agent-enterprise'))
      .limit(1)
    const start = new Date(now.getTime() - 1 * 86_400_000)
    const end = new Date(now.getTime() + 29 * 86_400_000)
    const coveredRows = await db
      .insert(subscriptions)
      .values([
        {
          organizationId: org!.id,
          planId: erpPro!.id,
          status: 'active',
          billingPeriod: 'monthly',
          customPriceIdr: 1_000_000_000,
          currentPeriodStart: start,
          currentPeriodEnd: end,
        },
        {
          organizationId: org!.id,
          planId: agentPro!.id,
          status: 'active',
          billingPeriod: 'monthly',
          currentPeriodStart: start,
          currentPeriodEnd: end,
        },
      ])
      .returning()
    const [bundleSub] = await db
      .insert(subscriptions)
      .values({
        organizationId: org!.id,
        planId: bundle!.id,
        status: 'draft',
        billingPeriod: 'monthly',
        currentPeriodStart: now,
        currentPeriodEnd: new Date(now.getTime() + 30 * 86_400_000),
      })
      .returning()
    const invoice = await issueInvoice(db, {
      organizationId: org!.id,
      subscriptionId: bundleSub!.id,
      periodStart: now,
      periodEnd: bundleSub!.currentPeriodEnd!,
      dueAt: now,
      now,
    })
    assert.equal(invoice.totalIdr, 0)
    const lines = await db.select().from(invoiceLines).where(eq(invoiceLines.invoiceId, invoice.id))
    for (const c of coveredRows) assert.ok(lines.some((l) => l.description.includes(c.id)))
    const callbackToken = `bundle-credit-${crypto.randomUUID()}`
    await db
      .insert(settings)
      .values({ key: 'xendit_callback_token', value: callbackToken })
      .onConflictDoUpdate({ target: settings.key, set: { value: callbackToken } })
    const externalId = `rp-${invoice.id}`
    await db
      .insert(payments)
      .values({ invoiceId: invoice.id, externalId, amountIdr: 0, method: 'qris' })
    const app = buildApp({
      pingDb: async () => {},
      db,
      requireOrgAdmin: () => ({ userId: 'billing-test' }),
    })
    try {
      const response = await app.inject({
        method: 'POST',
        url: '/v1/webhooks/xendit',
        headers: { 'x-callback-token': callbackToken },
        payload: { external_id: externalId, status: 'PAID', amount: 0 },
      })
      assert.equal(response.statusCode, 200, response.body)
      for (const c of coveredRows) {
        const [row] = await db
          .select()
          .from(subscriptions)
          .where(eq(subscriptions.id, c.id))
          .limit(1)
        assert.equal(row!.status, 'cancelled')
      }
    } finally {
      await app.close()
      await db.execute(sql`delete from settings where key = 'xendit_callback_token'`)
      await db.delete(payments).where(eq(payments.invoiceId, invoice.id))
      await db.delete(invoices).where(eq(invoices.id, invoice.id))
      await db.delete(subscriptions).where(eq(subscriptions.organizationId, org!.id))
      await db.delete(organizations).where(eq(organizations.id, org!.id))
      await pool.end()
    }
  },
)

test(
  'dunning offsets are read from settings',
  { skip: !url && 'DATABASE_URL not set' },
  async () => {
    await runMigrations(url!)
    const { db, pool } = createDb(url!)
    await seed(db)
    const [prev] = await db
      .select()
      .from(settings)
      .where(eq(settings.key, 'dunning.past_due_to_grace_days'))
    const [org] = await db
      .insert(organizations)
      .values({ name: `dunning-settings-${crypto.randomUUID()}` })
      .returning()
    const [plan] = await db.select().from(plans).where(eq(plans.code, 'agent-starter')).limit(1)
    const now = new Date()
    const dueAt = new Date(now.getTime() - 1.5 * 86_400_000)
    const [sub] = await db
      .insert(subscriptions)
      .values({
        organizationId: org!.id,
        planId: plan!.id,
        status: 'past_due',
        billingPeriod: 'monthly',
        currentPeriodStart: new Date(dueAt.getTime() - 30 * 86_400_000),
        currentPeriodEnd: dueAt,
      })
      .returning()
    await db
      .insert(invoices)
      .values({
        number: `TEST-${crypto.randomUUID()}`,
        organizationId: org!.id,
        subscriptionId: sub!.id,
        status: 'open',
        dppIdr: 100,
        ppnIdr: 11,
        totalIdr: 111,
        taxRatePct: 11,
        periodStart: dueAt,
        periodEnd: new Date(dueAt.getTime() + 30 * 86_400_000),
        dueAt,
        issuedAt: dueAt,
      })
      .returning()
    try {
      assert.deepEqual((await loadDunningPolicy(db)).graceDays, 3)
      await db
        .update(settings)
        .set({ value: 1 })
        .where(eq(settings.key, 'dunning.past_due_to_grace_days'))
      assert.equal((await loadDunningPolicy(db)).graceDays, 1)
      await billingTick(db, now)
      const [state] = await db
        .select()
        .from(subscriptions)
        .where(eq(subscriptions.id, sub!.id))
        .limit(1)
      assert.equal(state!.status, 'grace_period')
    } finally {
      await db
        .update(settings)
        .set({ value: prev?.value ?? 3 })
        .where(eq(settings.key, 'dunning.past_due_to_grace_days'))
      await db.delete(invoices).where(eq(invoices.subscriptionId, sub!.id))
      await db.delete(subscriptions).where(eq(subscriptions.id, sub!.id))
      await db.delete(organizations).where(eq(organizations.id, org!.id))
      await pool.end()
    }
  },
)

for (const renewalStatus of ['paid', 'open', 'webhook', null] as const) {
  test(
    `period-end cancellation wins over ${renewalStatus ?? 'unissued'} renewal`,
    { skip: !url && 'DATABASE_URL not set' },
    async () => {
      await runMigrations(url!)
      const { db, pool } = createDb(url!)
      await seed(db)
      const end = new Date('2026-12-01T17:00:00Z')
      const start = new Date('2026-11-01T17:00:00Z')
      const [org] = await db
        .insert(organizations)
        .values({ name: `cancel-renewal-${crypto.randomUUID()}` })
        .returning()
      const [plan] = await db.select().from(plans).where(eq(plans.code, 'agent-starter')).limit(1)
      const [sub] = await db
        .insert(subscriptions)
        .values({
          organizationId: org!.id,
          planId: plan!.id,
          status: 'active',
          billingPeriod: 'monthly',
          currentPeriodStart: start,
          currentPeriodEnd: end,
          cancelAtPeriodEnd: true,
          scheduledChange: { billingPeriod: 'annual', effectiveAt: end.toISOString() },
        })
        .returning()
      try {
        // The lead-time tick must not generate a renewal for pending cancellation.
        await billingTick(db, new Date(end.getTime() - 86_400_000))
        assert.equal(
          (await db.select().from(invoices).where(eq(invoices.subscriptionId, sub!.id))).length,
          0,
        )
        if (renewalStatus) {
          // Simulate an invoice issued (and possibly paid) before cancellation was requested.
          const invoice = await issueInvoice(db, {
            organizationId: org!.id,
            subscriptionId: sub!.id,
            periodStart: end,
            periodEnd: calculatePeriodEnd(end, 'monthly'),
            dueAt: end,
            now: new Date(end.getTime() - 86_400_000),
          })
          if (renewalStatus === 'webhook') {
            const token = `cancel-callback-${crypto.randomUUID()}`
            await db
              .insert(settings)
              .values({ key: 'xendit_callback_token', value: token })
              .onConflictDoUpdate({ target: settings.key, set: { value: token } })
            const externalId = `rp-${invoice.id}`
            await db
              .insert(payments)
              .values({
                invoiceId: invoice.id,
                externalId,
                amountIdr: invoice.totalIdr,
                method: 'qris',
              })
            const app = buildApp({
              pingDb: async () => {},
              db,
              requireOrgAdmin: () => ({ userId: 'billing-test' }),
            })
            try {
              // The period has ended in real time, but the cancellation tick has not run.
              for (let callback = 0; callback < 2; callback++) {
                const response = await app.inject({
                  method: 'POST',
                  url: '/v1/webhooks/xendit',
                  headers: { 'x-callback-token': token },
                  payload: {
                    external_id: externalId,
                    status: 'PAID',
                    amount: invoice.totalIdr,
                  },
                })
                assert.equal(response.statusCode, 200, response.body)
              }
              const [beforeTick] = await db
                .select()
                .from(subscriptions)
                .where(eq(subscriptions.id, sub!.id))
              assert.equal(beforeTick!.currentPeriodEnd!.getTime(), end.getTime())
              assert.equal(beforeTick!.currentPeriodStart!.getTime(), start.getTime())
              assert.equal(beforeTick!.billingPeriod, 'monthly')
              const [settled] = await db.select().from(invoices).where(eq(invoices.id, invoice.id))
              assert.equal(settled!.status, 'paid')
            } finally {
              await app.close()
              await db.delete(payments).where(eq(payments.invoiceId, invoice.id))
              await db.delete(settings).where(eq(settings.key, 'xendit_callback_token'))
            }
          } else {
            await db
              .update(invoices)
              .set({ status: renewalStatus })
              .where(eq(invoices.id, invoice.id))
          }
        }
        await billingTick(db, end)
        await billingTick(db, new Date(end.getTime() + 60_000))
        const [state] = await db.select().from(subscriptions).where(eq(subscriptions.id, sub!.id))
        assert.equal(state!.status, 'cancelled')
        assert.equal(state!.currentPeriodStart!.getTime(), start.getTime())
        assert.equal(state!.currentPeriodEnd!.getTime(), end.getTime())
        assert.equal(state!.billingPeriod, 'monthly')
        const renewalInvoices = await db
          .select()
          .from(invoices)
          .where(eq(invoices.subscriptionId, sub!.id))
        assert.equal(renewalInvoices.length, renewalStatus ? 1 : 0)
        if (renewalStatus)
          assert.equal(
            renewalInvoices[0]!.status,
            renewalStatus === 'paid' || renewalStatus === 'webhook' ? 'paid' : 'void',
          )
        const events = await db
          .select()
          .from(outboxEvents)
          .where(eq(outboxEvents.organizationId, org!.id))
        assert.equal(
          events.filter((event) => event.type === 'subscription.status_changed').length,
          1,
        )
        assert.equal(
          events.filter((event) => event.type === 'invoice.refund_required').length,
          renewalStatus === 'paid' || renewalStatus === 'webhook' ? 1 : 0,
        )
      } finally {
        await db.delete(outboxEvents).where(eq(outboxEvents.organizationId, org!.id))
        await db.delete(invoices).where(eq(invoices.subscriptionId, sub!.id))
        await db.delete(subscriptions).where(eq(subscriptions.id, sub!.id))
        await db.delete(organizations).where(eq(organizations.id, org!.id))
        await pool.end()
      }
    },
  )
}
