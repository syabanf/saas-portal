import { and, eq, gte, inArray, lte, sql } from 'drizzle-orm'
import type { Db } from '../db/client'
import {
  addons,
  invoiceLines,
  invoices,
  outboxEvents,
  plans,
  settings,
  subscriptionAddons,
  subscriptions,
} from '../db/schema'
import { linePrice, roundHalfUp } from './pricing'
import {
  DAY_MS,
  dunningEvent,
  periodEnd,
  transition,
  type SubscriptionState,
} from './state-machine'

export async function nextInvoiceNumber(
  tx: Parameters<Parameters<Db['transaction']>[0]>[0],
  year: number,
): Promise<string> {
  const rows = await tx.execute(
    sql`INSERT INTO invoice_counters (year, last_value) VALUES (${year}, 1) ON CONFLICT (year) DO UPDATE SET last_value = invoice_counters.last_value + 1 RETURNING last_value`,
  )
  const value = Number((rows as unknown as { rows: { last_value: number }[] }).rows[0]?.last_value)
  return `INV-${year}-${String(value).padStart(5, '0')}`
}

export async function issueInvoice(
  db: Db,
  input: {
    organizationId: string
    subscriptionId: string
    periodStart: Date
    periodEnd: Date
    dueAt: Date
    now?: Date
  },
) {
  const now = input.now ?? new Date()
  try {
    return await db.transaction(async (tx) => {
      const existing = await tx
        .select()
        .from(invoices)
        .where(
          and(
            eq(invoices.subscriptionId, input.subscriptionId),
            eq(invoices.periodStart, input.periodStart),
            inArray(invoices.status, ['draft', 'open', 'overdue', 'paid']),
          ),
        )
        .limit(1)
      if (existing[0]) return existing[0]
      const [sub] = await tx
        .select()
        .from(subscriptions)
        .where(eq(subscriptions.id, input.subscriptionId))
        .limit(1)
      if (!sub) throw new Error('Subscription not found')
      const [plan] = await tx.select().from(plans).where(eq(plans.id, sub.planId)).limit(1)
      if (!plan) throw new Error('Plan not found')
      const [taxSetting] = await tx
        .select()
        .from(settings)
        .where(eq(settings.key, 'tax.ppn_rate_pct'))
        .limit(1)
      const [issuerSetting] = await tx
        .select()
        .from(settings)
        .where(eq(settings.key, 'invoice_issuer'))
        .limit(1)
      const rate = taxSetting ? Number(taxSetting.value) : 11
      const planPrice = linePrice(
        {
          monthlyPriceIdr: plan.monthlyPriceIdr,
          annualDiscountPct: plan.annualDiscountPct,
          customPriceIdr: sub.customPriceIdr,
        },
        sub.billingPeriod,
      )
      const addonRows = await tx
        .select({ addon: addons, quantity: subscriptionAddons.quantity })
        .from(subscriptionAddons)
        .innerJoin(addons, eq(subscriptionAddons.addonId, addons.id))
        .where(eq(subscriptionAddons.subscriptionId, sub.id))
      const lines = [
        {
          description: `${plan.name} (${sub.billingPeriod})`,
          amountIdr: planPrice,
          planId: plan.id,
          addonId: null as string | null,
        },
        ...addonRows.map(({ addon, quantity }) => ({
          description: `${addon.name} × ${quantity}`,
          amountIdr: addon.monthlyPriceIdr * quantity * (sub.billingPeriod === 'annual' ? 12 : 1),
          planId: null as string | null,
          addonId: addon.id,
        })),
      ]
      const dpp = lines.reduce((sum, line) => sum + line.amountIdr, 0)
      const ppn = roundHalfUp((dpp * rate) / 100)
      const number = await nextInvoiceNumber(tx, now.getUTCFullYear())
      const [invoice] = await tx
        .insert(invoices)
        .values({
          number,
          organizationId: input.organizationId,
          subscriptionId: sub.id,
          status: 'open',
          dppIdr: dpp,
          ppnIdr: ppn,
          totalIdr: dpp + ppn,
          taxRatePct: rate,
          periodStart: input.periodStart,
          periodEnd: input.periodEnd,
          dueAt: input.dueAt,
          issuedAt: now,
        })
        .returning()
      await tx.insert(invoiceLines).values(
        lines.map((line) => ({
          invoiceId: invoice!.id,
          description: line.description,
          quantity: 1,
          unitPriceIdr: line.amountIdr,
          amountIdr: line.amountIdr,
          planId: line.planId,
          addonId: line.addonId,
        })),
      )
      await tx.insert(outboxEvents).values({
        type: 'invoice.issued',
        organizationId: input.organizationId,
        payload: {
          invoiceId: invoice!.id,
          number,
          totalIdr: dpp + ppn,
          issuer: issuerSetting?.value ?? { name: 'PT WIT (WIT.ID)' },
        },
      })
      return invoice!
    })
  } catch (error) {
    const [existing] = await db
      .select()
      .from(invoices)
      .where(
        and(
          eq(invoices.subscriptionId, input.subscriptionId),
          eq(invoices.periodStart, input.periodStart),
          inArray(invoices.status, ['draft', 'open', 'overdue', 'paid']),
        ),
      )
      .limit(1)
    if (existing) return existing
    throw error
  }
}

/** Idempotent daily billing scheduler. All lifecycle times derive from the injected clock. */
export async function billingTick(db: Db, now = new Date()) {
  let issued = 0
  let transitioned = 0
  const cancelDue = await db
    .select()
    .from(subscriptions)
    .where(
      and(
        eq(subscriptions.status, 'active'),
        eq(subscriptions.cancelAtPeriodEnd, true),
        lte(subscriptions.currentPeriodEnd, now),
      ),
    )
  for (const sub of cancelDue) {
    await db
      .update(subscriptions)
      .set({ status: 'cancelled', cancelledAt: now })
      .where(eq(subscriptions.id, sub.id))
    await db.insert(outboxEvents).values({
      type: 'subscription.status_changed',
      organizationId: sub.organizationId,
      payload: { subscriptionId: sub.id, status: 'cancelled' },
    })
    transitioned++
  }
  const soon = new Date(now.getTime() + 7 * DAY_MS)
  const candidates = await db
    .select()
    .from(subscriptions)
    .where(
      and(
        inArrayStatus(),
        eq(subscriptions.cancelAtPeriodEnd, false),
        lte(subscriptions.currentPeriodEnd, soon),
        gte(subscriptions.currentPeriodEnd, now),
      ),
    )
  for (const sub of candidates) {
    if (!sub.currentPeriodEnd) continue
    if (sub.scheduledChange) {
      const change = sub.scheduledChange
      const nextPeriod = change.billingPeriod ?? sub.billingPeriod
      await db
        .update(subscriptions)
        .set({
          ...(change.planId ? { planId: change.planId } : {}),
          billingPeriod: nextPeriod,
          scheduledChange: null,
        })
        .where(eq(subscriptions.id, sub.id))
      await issueInvoice(db, {
        organizationId: sub.organizationId,
        subscriptionId: sub.id,
        periodStart: sub.currentPeriodEnd,
        periodEnd: periodEnd(sub.currentPeriodEnd, nextPeriod),
        dueAt: sub.currentPeriodEnd,
        now,
      })
    } else {
      await issueInvoice(db, {
        organizationId: sub.organizationId,
        subscriptionId: sub.id,
        periodStart: sub.currentPeriodEnd,
        periodEnd: periodEnd(sub.currentPeriodEnd, sub.billingPeriod),
        dueAt: sub.currentPeriodEnd,
        now,
      })
    }
    issued++
  }
  const trials = await db.select().from(subscriptions).where(eq(subscriptions.status, 'trial'))
  for (const sub of trials) {
    if (!sub.trialEndsAt) continue
    const day5 = new Date(sub.trialEndsAt.getTime() - 2 * DAY_MS)
    if (now >= day5 && now < sub.trialEndsAt) {
      await issueInvoice(db, {
        organizationId: sub.organizationId,
        subscriptionId: sub.id,
        periodStart: sub.trialEndsAt,
        periodEnd: periodEnd(sub.trialEndsAt, sub.billingPeriod),
        dueAt: sub.trialEndsAt,
        now,
      })
      issued++
    }
    if (now >= sub.trialEndsAt) {
      const paid = await db
        .select()
        .from(invoices)
        .where(and(eq(invoices.subscriptionId, sub.id), eq(invoices.status, 'paid')))
        .limit(1)
      if (!paid.length) {
        await db
          .update(subscriptions)
          .set({ status: 'suspended' })
          .where(eq(subscriptions.id, sub.id))
        await db.insert(outboxEvents).values({
          type: 'subscription.status_changed',
          organizationId: sub.organizationId,
          payload: {
            subscriptionId: sub.id,
            status: 'suspended',
            readOnlyUntil: new Date(sub.trialEndsAt.getTime() + 7 * DAY_MS).toISOString(),
          },
        })
        transitioned++
      }
    }
  }
  const late = await db
    .select()
    .from(invoices)
    .where(and(inArrayInvoiceStatus(), lte(invoices.dueAt, now)))
  for (const invoice of late) {
    if (!invoice.subscriptionId || !invoice.dueAt) continue
    const [sub] = await db
      .select()
      .from(subscriptions)
      .where(eq(subscriptions.id, invoice.subscriptionId))
      .limit(1)
    if (!sub) continue
    const event = dunningEvent(sub.status as SubscriptionState, invoice.dueAt, now)
    if (event) {
      const changed = transition(sub.status as SubscriptionState, event, now)
      await db
        .update(subscriptions)
        .set({ status: changed.status })
        .where(eq(subscriptions.id, sub.id))
      await db.insert(outboxEvents).values({
        type: 'subscription.status_changed',
        organizationId: sub.organizationId,
        payload: { subscriptionId: sub.id, status: changed.status },
      })
      transitioned++
    } else if (sub.status === 'active') {
      await db.update(subscriptions).set({ status: 'past_due' }).where(eq(subscriptions.id, sub.id))
      transitioned++
    }
  }
  const trialReadOnly = await db
    .select()
    .from(subscriptions)
    .where(
      and(
        eq(subscriptions.status, 'suspended'),
        sql`${subscriptions.trialEndsAt} is not null`,
        lte(subscriptions.trialEndsAt, new Date(now.getTime() - 7 * DAY_MS)),
      ),
    )
  for (const sub of trialReadOnly) {
    const [paid] = await db
      .select()
      .from(invoices)
      .where(and(eq(invoices.subscriptionId, sub.id), eq(invoices.status, 'paid')))
      .limit(1)
    if (!paid) {
      await db.update(subscriptions).set({ status: 'expired' }).where(eq(subscriptions.id, sub.id))
      await db.insert(outboxEvents).values({
        type: 'subscription.status_changed',
        organizationId: sub.organizationId,
        payload: { subscriptionId: sub.id, status: 'expired' },
      })
      transitioned++
    }
  }
  return { issued, transitioned }
}
function inArrayStatus() {
  return sql`${subscriptions.status} in ('active')`
}
function inArrayInvoiceStatus() {
  return sql`${invoices.status} in ('open','overdue')`
}
