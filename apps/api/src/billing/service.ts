import { and, eq, gte, inArray, lte, sql } from 'drizzle-orm'
import type { Db } from '../db/client'
import {
  addons,
  bundleItems,
  entitlements,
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
    planId?: string
    billingPeriod?: 'monthly' | 'annual'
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
      const [plan] = await tx
        .select()
        .from(plans)
        .where(eq(plans.id, input.planId ?? sub.planId))
        .limit(1)
      if (!plan) throw new Error('Plan not found')
      const billingPeriod = input.billingPeriod ?? sub.billingPeriod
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
          customPriceIdr: input.planId && input.planId !== sub.planId ? null : sub.customPriceIdr,
        },
        billingPeriod,
      )
      const addonRows = await tx
        .select({ addon: addons, quantity: subscriptionAddons.quantity })
        .from(subscriptionAddons)
        .innerJoin(addons, eq(subscriptionAddons.addonId, addons.id))
        .where(eq(subscriptionAddons.subscriptionId, sub.id))
      const lines = [
        {
          description: `${plan.name} (${billingPeriod})`,
          amountIdr: planPrice,
          planId: plan.id,
          addonId: null as string | null,
        },
        ...addonRows.map(({ addon, quantity }) => ({
          description: `${addon.name} × ${quantity}`,
          amountIdr: addon.monthlyPriceIdr * quantity * (billingPeriod === 'annual' ? 12 : 1),
          planId: null as string | null,
          addonId: addon.id,
        })),
      ]
      if (!plan.applicationId) {
        const included = await tx
          .select({ planId: bundleItems.planId })
          .from(bundleItems)
          .where(eq(bundleItems.bundlePlanId, plan.id))
        const coveredPlanIds = included.map(({ planId }) => planId)
        if (coveredPlanIds.length) {
          const coveredSubs = await tx
            .select()
            .from(subscriptions)
            .where(
              and(
                eq(subscriptions.organizationId, input.organizationId),
                inArray(subscriptions.planId, coveredPlanIds),
                inArray(subscriptions.status, ['active', 'past_due', 'grace_period']),
                gte(subscriptions.currentPeriodEnd, now),
              ),
            )
          let remainingCredit = planPrice
          for (const coveredSub of coveredSubs) {
            if (!coveredSub.currentPeriodStart || !coveredSub.currentPeriodEnd) continue
            const [coveredPlan] = await tx
              .select()
              .from(plans)
              .where(eq(plans.id, coveredSub.planId))
              .limit(1)
            if (!coveredPlan) continue
            const coveredPrice = linePrice(
              {
                monthlyPriceIdr: coveredPlan.monthlyPriceIdr,
                annualDiscountPct: coveredPlan.annualDiscountPct,
                customPriceIdr: coveredSub.customPriceIdr,
              },
              coveredSub.billingPeriod,
            )
            const duration =
              coveredSub.currentPeriodEnd.getTime() - coveredSub.currentPeriodStart.getTime()
            const remaining = Math.max(0, coveredSub.currentPeriodEnd.getTime() - now.getTime())
            // Every covered subscription gets a credit line, even a 0 IDR one, because the
            // line is what marks it for cancellation when the bundle activates. Credit is
            // capped at the bundle price (invoice floors at 0); leftover credit is forfeited,
            // not carried forward.
            const credit = Math.max(
              0,
              Math.min(remainingCredit, roundHalfUp((coveredPrice * remaining) / duration)),
            )
            lines.push({
              description: `Bundle replacement credit for subscription=${coveredSub.id}`,
              amountIdr: -credit,
              planId: coveredPlan.id,
              addonId: null,
            })
            remainingCredit -= credit
          }
        }
      }
      const dpp = Math.max(
        0,
        lines.reduce((sum, line) => sum + line.amountIdr, 0),
      )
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
export async function loadDunningPolicy(db: Db) {
  const rows = await db
    .select()
    .from(settings)
    .where(
      inArray(settings.key, [
        'billing.invoice_due_days',
        'dunning.past_due_to_grace_days',
        'dunning.grace_to_suspended_days',
        'dunning.suspended_to_expired_days',
      ]),
    )
  const num = (key: string, fallback: number) => {
    const value = Number(rows.find((row) => row.key === key)?.value)
    return Number.isFinite(value) && value >= 0 ? value : fallback
  }
  // All offsets are days relative to the invoice due date (H-7, H+3, H+7, H+30).
  return {
    invoiceLeadDays: num('billing.invoice_due_days', 7),
    graceDays: num('dunning.past_due_to_grace_days', 3),
    suspendDays: num('dunning.grace_to_suspended_days', 7),
    expireDays: num('dunning.suspended_to_expired_days', 30),
  }
}

/** Roll subscriptions whose period ended and whose next-period invoice is paid. */
async function rollPaidPeriods(db: Db, now: Date) {
  let rolled = 0
  const due = await db
    .select({ sub: subscriptions, invoice: invoices })
    .from(subscriptions)
    .innerJoin(
      invoices,
      and(
        eq(invoices.subscriptionId, subscriptions.id),
        eq(invoices.periodStart, subscriptions.currentPeriodEnd),
        eq(invoices.status, 'paid'),
      ),
    )
    .where(
      and(
        inArray(subscriptions.status, ['active', 'past_due', 'grace_period']),
        eq(subscriptions.cancelAtPeriodEnd, false),
        lte(subscriptions.currentPeriodEnd, now),
      ),
    )
  for (const { sub, invoice } of due) {
    if (!invoice.periodStart) continue
    await db.transaction(async (tx) => {
      const scheduled = sub.scheduledChange
      const applies = Boolean(
        scheduled?.effectiveAt && new Date(scheduled.effectiveAt) <= invoice.periodStart!,
      )
      await tx
        .update(subscriptions)
        .set({
          ...(applies
            ? {
                planId: scheduled?.planId ?? sub.planId,
                billingPeriod: scheduled?.billingPeriod ?? sub.billingPeriod,
                scheduledChange: null,
                ...(scheduled?.planId && scheduled.planId !== sub.planId
                  ? { customPriceIdr: null }
                  : {}),
              }
            : {}),
          status: 'active',
          currentPeriodStart: invoice.periodStart!,
          currentPeriodEnd: invoice.periodEnd ?? periodEnd(invoice.periodStart!, sub.billingPeriod),
        })
        .where(eq(subscriptions.id, sub.id))
      await reconcileEntitlements(tx, sub.organizationId)
    })
    rolled++
  }
  return rolled
}

export async function billingTick(db: Db, now = new Date()) {
  let issued = 0
  let transitioned = 0
  const policy = await loadDunningPolicy(db)
  const cancelDue = await db
    .select()
    .from(subscriptions)
    .where(
      and(
        inArray(subscriptions.status, ['active', 'past_due', 'grace_period', 'suspended']),
        eq(subscriptions.cancelAtPeriodEnd, true),
        lte(subscriptions.currentPeriodEnd, now),
      ),
    )
  for (const sub of cancelDue) {
    await db.transaction(async (tx) => {
      await tx
        .update(subscriptions)
        .set({ status: 'cancelled', cancelledAt: now })
        .where(eq(subscriptions.id, sub.id))
      const renewals = await tx
        .select()
        .from(invoices)
        .where(
          and(
            eq(invoices.subscriptionId, sub.id),
            eq(invoices.periodStart, sub.currentPeriodEnd!),
            inArray(invoices.status, ['draft', 'open', 'overdue', 'paid']),
          ),
        )
      for (const invoice of renewals) {
        if (invoice.status === 'paid') {
          // Keep the paid invoice as an accounting record. Cancellation takes precedence:
          // flag the unused renewal for manual refund/credit, never extend the period.
          await tx.insert(outboxEvents).values({
            type: 'invoice.refund_required',
            organizationId: sub.organizationId,
            payload: {
              invoiceId: invoice.id,
              subscriptionId: sub.id,
              reason: 'cancel_at_period_end',
            },
          })
        } else {
          // Only void the unused renewal, not outstanding charges for the current period.
          await tx.update(invoices).set({ status: 'void' }).where(eq(invoices.id, invoice.id))
        }
      }
      await tx.insert(outboxEvents).values({
        type: 'subscription.status_changed',
        organizationId: sub.organizationId,
        payload: { subscriptionId: sub.id, status: 'cancelled' },
      })
      await reconcileEntitlements(tx, sub.organizationId)
    })
    transitioned++
  }
  transitioned += await rollPaidPeriods(db, now)
  const soon = new Date(now.getTime() + policy.invoiceLeadDays * DAY_MS)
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
      await issueInvoice(db, {
        organizationId: sub.organizationId,
        subscriptionId: sub.id,
        periodStart: sub.currentPeriodEnd,
        periodEnd: periodEnd(sub.currentPeriodEnd, nextPeriod),
        dueAt: sub.currentPeriodEnd,
        now,
        planId: change.planId ?? sub.planId,
        billingPeriod: nextPeriod,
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
    const event = dunningEvent(sub.status as SubscriptionState, invoice.dueAt, now, policy)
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
      await db.transaction((tx) => reconcileEntitlements(tx, sub.organizationId))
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

type BillingTx = Parameters<Parameters<Db['transaction']>[0]>[0]
type EffectiveQuotaMap = Record<string, number | boolean | null>

function stableJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`
  if (value && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>).sort(([a], [b]) =>
      a.localeCompare(b),
    )
    return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${stableJson(item)}`).join(',')}}`
  }
  return JSON.stringify(value)
}

/** Rebuilds org×app quotas from all non-terminal subscriptions, bumping versions only on value changes. */
export async function reconcileEntitlements(tx: BillingTx, organizationId: string): Promise<void> {
  const activeSubscriptions = await tx
    .select()
    .from(subscriptions)
    .where(
      and(
        eq(subscriptions.organizationId, organizationId),
        inArray(subscriptions.status, ['trial', 'active', 'past_due', 'grace_period', 'suspended']),
      ),
    )
  const computed = new Map<string, EffectiveQuotaMap>()
  for (const sub of activeSubscriptions) {
    const [plan] = await tx.select().from(plans).where(eq(plans.id, sub.planId)).limit(1)
    if (!plan) continue
    const covered = plan.applicationId
      ? [plan]
      : await tx
          .select({ plan: plans })
          .from(bundleItems)
          .innerJoin(plans, eq(bundleItems.planId, plans.id))
          .where(eq(bundleItems.bundlePlanId, plan.id))
          .then((rows) => rows.map((row) => row.plan))
    const attachedAddons = await tx
      .select({ addon: addons, quantity: subscriptionAddons.quantity })
      .from(subscriptionAddons)
      .innerJoin(addons, eq(subscriptionAddons.addonId, addons.id))
      .where(eq(subscriptionAddons.subscriptionId, sub.id))
    for (const appPlan of covered) {
      if (!appPlan.applicationId) continue
      const appAddons = attachedAddons.filter(
        ({ addon }) => addon.applicationId === appPlan.applicationId,
      )
      const quotas: EffectiveQuotaMap = { ...(appPlan.quotas as EffectiveQuotaMap) }
      for (const { addon, quantity } of appAddons) {
        const current = quotas[addon.quotaKey]
        quotas[addon.quotaKey] =
          typeof current === 'number'
            ? current + addon.quotaAmount * quantity
            : addon.quotaAmount * quantity
      }
      for (const [key, value] of Object.entries(plan.quotas as EffectiveQuotaMap)) {
        if (value === null || typeof value === 'boolean') quotas[key] = value
        else if (typeof value === 'number')
          quotas[key] = Math.max(
            typeof quotas[key] === 'number' ? (quotas[key] as number) : 0,
            value,
          )
      }
      const current = computed.get(appPlan.applicationId) ?? {}
      for (const [key, value] of Object.entries(quotas)) {
        const prior = current[key]
        current[key] =
          typeof value === 'number' && typeof prior === 'number' ? Math.max(prior, value) : value
      }
      computed.set(appPlan.applicationId, current)
    }
  }
  const previous = await tx
    .select()
    .from(entitlements)
    .where(eq(entitlements.organizationId, organizationId))
  const appIds = new Set([...computed.keys(), ...previous.map((entry) => entry.applicationId)])
  for (const applicationId of appIds) {
    const quotas = computed.get(applicationId) ?? {}
    const existing = previous.find((entry) => entry.applicationId === applicationId)
    if (existing && stableJson(existing.quotas) === stableJson(quotas)) continue
    const version = existing ? existing.version + 1 : 1
    await tx
      .insert(entitlements)
      .values({ organizationId, applicationId, quotas, version })
      .onConflictDoUpdate({
        target: [entitlements.organizationId, entitlements.applicationId],
        set: { quotas, version, updatedAt: new Date() },
      })
    await tx.insert(outboxEvents).values({
      type: 'entitlement.updated',
      organizationId,
      applicationId,
      payload: { quotas, version },
    })
  }
}
