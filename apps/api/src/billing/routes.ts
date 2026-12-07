import { timingSafeEqual } from 'node:crypto'
import type { FastifyInstance, FastifyRequest } from 'fastify'
import { and, eq, gte, inArray, lte } from 'drizzle-orm'
import type { AppDeps } from '../app'
import {
  addons,
  invoiceLines,
  invoices,
  outboxEvents,
  plans,
  settings,
  subscriptions,
} from '../db/schema'
import { issueInvoice, nextInvoiceNumber, reconcileEntitlements } from './service'
import { linePrice, prorataUpgrade, quote } from './pricing'
import { periodEnd, transition } from './state-machine'
import { FakeXendit, type PaymentProvider } from './payments'

const idParam = (request: FastifyRequest, key: string): string =>
  (request.params as Record<string, string>)[key]!
function orgAdmin(deps: AppDeps, request: FastifyRequest, orgId: string) {
  if (deps.requireOrgAdmin) return deps.requireOrgAdmin(request, orgId)
  if (process.env.NODE_ENV !== 'development' && process.env.NODE_ENV !== 'test')
    throw Object.assign(new Error('Authentication required'), { statusCode: 401 })
  const org = request.headers['x-dev-org-id']
  const user = request.headers['x-dev-user-id']
  if (typeof org !== 'string' || org !== orgId || typeof user !== 'string')
    throw Object.assign(new Error('Organization admin required'), { statusCode: 401 })
  return { userId: user }
}

export function registerBillingRoutes(
  app: FastifyInstance,
  deps: AppDeps,
  provider: PaymentProvider | null = deps.paymentProvider ??
    (process.env.NODE_ENV === 'development' || process.env.NODE_ENV === 'test'
      ? new FakeXendit()
      : null),
) {
  const db = deps.db!
  app.get('/v1/orgs/:orgId/quote', async (request) => {
    const orgId = idParam(request, 'orgId')
    await orgAdmin(deps, request, orgId)
    const query = request.query as {
      planId?: string
      period?: 'monthly' | 'annual'
      addonIds?: string
    }
    if (!query.planId || !['monthly', 'annual'].includes(query.period ?? ''))
      throw Object.assign(new Error('planId and valid period required'), { statusCode: 400 })
    const [plan] = await db
      .select()
      .from(plans)
      .where(and(eq(plans.id, query.planId), eq(plans.active, true)))
      .limit(1)
    if (!plan) throw Object.assign(new Error('Plan not found'), { statusCode: 404 })
    const selected = query.addonIds ? query.addonIds.split(',').filter(Boolean) : []
    const addonRows = selected.length
      ? await db
          .select()
          .from(addons)
          .where(and(inArray(addons.id, selected), eq(addons.active, true)))
      : []
    const [tax] = await db
      .select()
      .from(settings)
      .where(eq(settings.key, 'tax.ppn_rate_pct'))
      .limit(1)
    const rate = tax ? Number(tax.value) : 11
    return quote(
      { monthlyPriceIdr: plan.monthlyPriceIdr, annualDiscountPct: plan.annualDiscountPct },
      query.period!,
      addonRows.map((a) => ({ monthlyPriceIdr: a.monthlyPriceIdr })),
      rate,
    )
  })

  app.get('/v1/orgs/:orgId/subscriptions', async (request) => {
    const orgId = idParam(request, 'orgId')
    await orgAdmin(deps, request, orgId)
    return db.select().from(subscriptions).where(eq(subscriptions.organizationId, orgId))
  })

  app.post('/v1/orgs/:orgId/subscriptions/trial', async (request, reply) => {
    const orgId = idParam(request, 'orgId')
    const actor = await orgAdmin(deps, request, orgId)
    const body = request.body as { planId?: string }
    if (!body?.planId) throw Object.assign(new Error('planId required'), { statusCode: 400 })
    const [plan] = await db
      .select()
      .from(plans)
      .where(and(eq(plans.id, body.planId), eq(plans.active, true)))
      .limit(1)
    if (!plan || !plan.applicationId || plan.trialDays <= 0)
      throw Object.assign(new Error('Plan has no trial'), { statusCode: 400 })
    const existingTrial = await db
      .select({ id: subscriptions.id })
      .from(subscriptions)
      .innerJoin(plans, eq(subscriptions.planId, plans.id))
      .where(
        and(
          eq(subscriptions.organizationId, orgId),
          eq(plans.applicationId, plan.applicationId),
          inArray(subscriptions.status, [
            'trial',
            'active',
            'past_due',
            'grace_period',
            'suspended',
            'expired',
          ]),
        ),
      )
      .limit(1)
    if (existingTrial.length)
      throw Object.assign(new Error('Trial already used for this application'), { statusCode: 409 })
    const now = new Date()
    const dates = transition('draft', 'start_trial', now, {
      trialDays: 7,
      readOnlyDays: 7,
      graceDays: 3,
      suspendDays: 7,
      expireDays: 30,
    })
    const [created] = await db.transaction(async (tx) => {
      const [sub] = await tx
        .insert(subscriptions)
        .values({
          organizationId: orgId,
          planId: plan.id,
          status: 'trial',
          billingPeriod: 'monthly',
          currentPeriodStart: now,
          currentPeriodEnd: dates.trialEndsAt!,
          trialEndsAt: dates.trialEndsAt,
        })
        .returning()
      await tx.insert(outboxEvents).values({
        type: 'subscription.status_changed',
        organizationId: orgId,
        applicationId: plan.applicationId,
        payload: { subscriptionId: sub!.id, status: 'trial', actorUserId: actor.userId },
      })
      await reconcileEntitlements(tx, orgId)
      return [sub]
    })
    return reply.code(201).send(created)
  })

  app.post('/v1/orgs/:orgId/subscriptions', async (request, reply) => {
    const orgId = idParam(request, 'orgId')
    await orgAdmin(deps, request, orgId)
    const body = request.body as {
      planId?: string
      billingPeriod?: 'monthly' | 'annual'
      customPriceIdr?: number
    }
    if (
      !body?.planId ||
      !['monthly', 'annual'].includes(body.billingPeriod ?? '') ||
      body.customPriceIdr !== undefined
    )
      throw Object.assign(
        new Error('planId and billingPeriod required; custom prices are sales-managed'),
        { statusCode: 400 },
      )
    const [plan] = await db
      .select()
      .from(plans)
      .where(and(eq(plans.id, body.planId), eq(plans.active, true)))
      .limit(1)
    if (!plan) throw Object.assign(new Error('Plan not found'), { statusCode: 404 })
    const now = new Date()
    const [created] = await db
      .insert(subscriptions)
      .values({
        organizationId: orgId,
        planId: plan.id,
        status: 'draft',
        billingPeriod: body.billingPeriod!,
        customPriceIdr: body.customPriceIdr,
        currentPeriodStart: now,
        currentPeriodEnd: periodEnd(now, body.billingPeriod!),
      })
      .returning()
    const invoice = await issueInvoice(db, {
      organizationId: orgId,
      subscriptionId: created!.id,
      periodStart: now,
      periodEnd: created!.currentPeriodEnd!,
      dueAt: now,
      now,
    })
    return reply.code(201).send({ subscription: created, invoice })
  })

  app.post('/v1/orgs/:orgId/subscriptions/:subscriptionId/upgrade', async (request, reply) => {
    const orgId = idParam(request, 'orgId')
    await orgAdmin(deps, request, orgId)
    const subId = idParam(request, 'subscriptionId')
    const body = request.body as { planId?: string }
    if (!body?.planId) throw Object.assign(new Error('planId required'), { statusCode: 400 })
    const [sub] = await db
      .select()
      .from(subscriptions)
      .where(and(eq(subscriptions.id, subId), eq(subscriptions.organizationId, orgId)))
      .limit(1)
    const [nextPlan] = await db
      .select()
      .from(plans)
      .where(and(eq(plans.id, body.planId), eq(plans.active, true)))
      .limit(1)
    if (
      !sub ||
      !nextPlan ||
      sub.status !== 'active' ||
      !sub.currentPeriodEnd ||
      !sub.currentPeriodStart
    )
      throw Object.assign(new Error('Active subscription and plan required'), { statusCode: 400 })
    const [oldPlan] = await db.select().from(plans).where(eq(plans.id, sub.planId)).limit(1)
    if (!oldPlan) throw Object.assign(new Error('Current plan not found'), { statusCode: 404 })
    const periodStart = sub.currentPeriodStart
    const periodEndAt = sub.currentPeriodEnd
    const now = new Date()
    const currentPrice = linePrice(
      {
        monthlyPriceIdr: oldPlan.monthlyPriceIdr,
        annualDiscountPct: oldPlan.annualDiscountPct,
        customPriceIdr: sub.customPriceIdr,
      },
      sub.billingPeriod,
    )
    const targetPrice = linePrice(
      { monthlyPriceIdr: nextPlan.monthlyPriceIdr, annualDiscountPct: nextPlan.annualDiscountPct },
      sub.billingPeriod,
    )
    const diff = targetPrice - currentPrice
    if (diff <= 0)
      throw Object.assign(new Error('Target plan is not an upgrade'), { statusCode: 400 })
    const dpp = prorataUpgrade(
      diff,
      Math.max(0, sub.currentPeriodEnd.getTime() - now.getTime()),
      sub.currentPeriodEnd.getTime() - sub.currentPeriodStart.getTime(),
    )
    const [result] = await db.transaction(async (tx) => {
      const [locked] = await tx
        .select()
        .from(subscriptions)
        .where(eq(subscriptions.id, sub.id))
        .for('update')
      if (
        !locked ||
        locked.status !== 'active' ||
        locked.planId !== sub.planId ||
        locked.currentPeriodStart?.getTime() !== periodStart.getTime() ||
        locked.currentPeriodEnd?.getTime() !== periodEndAt.getTime()
      )
        throw Object.assign(new Error('Subscription changed; request a fresh upgrade quote'), {
          statusCode: 409,
        })
      const [pendingUpgrade] = await tx
        .select({ id: invoices.id })
        .from(invoices)
        .where(
          and(
            eq(invoices.subscriptionId, locked.id),
            eq(invoices.status, 'open'),
            gte(invoices.periodStart, periodStart),
            lte(invoices.periodStart, periodEndAt),
          ),
        )
        .limit(1)
      if (pendingUpgrade)
        throw Object.assign(new Error('An invoice is already outstanding for this subscription'), {
          statusCode: 409,
        })
      const [tax] = await tx
        .select()
        .from(settings)
        .where(eq(settings.key, 'tax.ppn_rate_pct'))
        .limit(1)
      const rate = tax ? Number(tax.value) : 11
      const ppn = Math.floor((dpp * rate) / 100 + 0.5)
      const number = await nextInvoiceNumber(tx, now.getUTCFullYear())
      const [invoice] = await tx
        .insert(invoices)
        .values({
          number,
          organizationId: orgId,
          subscriptionId: sub.id,
          status: 'open',
          dppIdr: dpp,
          ppnIdr: ppn,
          totalIdr: dpp + ppn,
          taxRatePct: rate,
          periodStart: now,
          periodEnd: sub.currentPeriodEnd,
          dueAt: now,
          issuedAt: now,
        })
        .returning()
      await tx.insert(invoiceLines).values({
        invoiceId: invoice!.id,
        description: `Prorated upgrade to ${nextPlan.name}`,
        quantity: 1,
        unitPriceIdr: dpp,
        amountIdr: dpp,
        planId: nextPlan.id,
      })
      await tx.insert(outboxEvents).values({
        type: 'invoice.issued',
        organizationId: orgId,
        applicationId: nextPlan.applicationId,
        payload: { invoiceId: invoice!.id, number, totalIdr: dpp + ppn },
      })
      return [invoice]
    })
    return reply.code(201).send({ invoice: result, prorataIdr: dpp })
  })

  app.post('/v1/orgs/:orgId/subscriptions/:subscriptionId/schedule-change', async (request) => {
    const orgId = idParam(request, 'orgId')
    await orgAdmin(deps, request, orgId)
    const subId = idParam(request, 'subscriptionId')
    const body = request.body as { planId?: string; billingPeriod?: 'monthly' | 'annual' }
    const [sub] = await db
      .select()
      .from(subscriptions)
      .where(and(eq(subscriptions.id, subId), eq(subscriptions.organizationId, orgId)))
      .limit(1)
    if (!sub || !sub.currentPeriodEnd)
      throw Object.assign(new Error('Subscription not found'), { statusCode: 404 })
    if (
      body.planId &&
      !(await db.select().from(plans).where(eq(plans.id, body.planId)).limit(1)).length
    )
      throw Object.assign(new Error('Plan not found'), { statusCode: 404 })
    const scheduledChange = {
      ...(body.planId ? { planId: body.planId } : {}),
      ...(body.billingPeriod ? { billingPeriod: body.billingPeriod } : {}),
      effectiveAt: sub.currentPeriodEnd.toISOString(),
    }
    const [updated] = await db
      .update(subscriptions)
      .set({ scheduledChange })
      .where(eq(subscriptions.id, sub.id))
      .returning()
    return updated
  })
  app.delete('/v1/orgs/:orgId/subscriptions/:subscriptionId/scheduled-change', async (request) => {
    const orgId = idParam(request, 'orgId')
    await orgAdmin(deps, request, orgId)
    const subId = idParam(request, 'subscriptionId')
    const [sub] = await db
      .select()
      .from(subscriptions)
      .where(and(eq(subscriptions.id, subId), eq(subscriptions.organizationId, orgId)))
      .limit(1)
    if (!sub) return { withdrawn: false }
    if (sub.currentPeriodEnd) {
      const [issued] = await db
        .select()
        .from(invoices)
        .where(
          and(eq(invoices.subscriptionId, sub.id), eq(invoices.periodStart, sub.currentPeriodEnd)),
        )
        .limit(1)
      if (issued)
        throw Object.assign(
          new Error('Change can no longer be withdrawn after next invoice is issued'),
          { statusCode: 409 },
        )
    }
    const [updated] = await db
      .update(subscriptions)
      .set({ scheduledChange: null })
      .where(eq(subscriptions.id, sub.id))
      .returning()
    return updated ?? { withdrawn: false }
  })
  app.post('/v1/orgs/:orgId/subscriptions/:subscriptionId/cancel', async (request) => {
    const orgId = idParam(request, 'orgId')
    await orgAdmin(deps, request, orgId)
    return db
      .update(subscriptions)
      .set({ cancelAtPeriodEnd: true, cancelledAt: new Date() })
      .where(
        and(
          eq(subscriptions.id, idParam(request, 'subscriptionId')),
          eq(subscriptions.organizationId, orgId),
        ),
      )
      .returning()
  })

  app.get('/v1/orgs/:orgId/invoices', async (request) => {
    const orgId = idParam(request, 'orgId')
    await orgAdmin(deps, request, orgId)
    return db.select().from(invoices).where(eq(invoices.organizationId, orgId))
  })
  app.get('/v1/orgs/:orgId/invoices/:invoiceId', async (request) => {
    const orgId = idParam(request, 'orgId')
    await orgAdmin(deps, request, orgId)
    const [invoice] = await db
      .select()
      .from(invoices)
      .where(
        and(eq(invoices.organizationId, orgId), eq(invoices.id, idParam(request, 'invoiceId'))),
      )
      .limit(1)
    if (!invoice) throw Object.assign(new Error('Invoice not found'), { statusCode: 404 })
    const lines = await db
      .select()
      .from((await import('../db/schema')).invoiceLines)
      .where(eq((await import('../db/schema')).invoiceLines.invoiceId, invoice.id))
    return { ...invoice, lines }
  })
  app.post('/v1/orgs/:orgId/invoices/:invoiceId/checkout', async (request) => {
    const orgId = idParam(request, 'orgId')
    await orgAdmin(deps, request, orgId)
    const invoiceId = idParam(request, 'invoiceId')
    const [invoice] = await db
      .select()
      .from(invoices)
      .where(and(eq(invoices.organizationId, orgId), eq(invoices.id, invoiceId)))
      .limit(1)
    if (!invoice || !invoice.number || !['open', 'overdue'].includes(invoice.status))
      throw Object.assign(new Error('Outstanding issued invoice not found'), { statusCode: 404 })
    const body = request.body as { method?: 'virtual_account' | 'qris' | 'ewallet' | 'retail' }
    const allowed = ['virtual_account', 'qris', 'ewallet', 'retail'] as const
    const method = body?.method ?? 'virtual_account'
    if (!allowed.includes(method))
      throw Object.assign(new Error('Unsupported payment method'), { statusCode: 400 })
    const externalId = `rp-${invoice.id}`
    const [existing] = await db
      .select()
      .from((await import('../db/schema')).payments)
      .where(eq((await import('../db/schema')).payments.externalId, externalId))
      .limit(1)
    if (existing) return existing
    if (!provider)
      throw Object.assign(new Error('Payment provider is not configured'), { statusCode: 503 })
    const result = await provider.createPayment({
      externalId,
      amountIdr: invoice.totalIdr,
      methods: [method],
      description: invoice.number,
    })
    const [payment] = await db
      .insert((await import('../db/schema')).payments)
      .values({
        invoiceId,
        externalId,
        amountIdr: invoice.totalIdr,
        checkoutUrl: result.checkoutUrl,
        providerReference: result.reference,
        method,
      })
      .returning()
    return payment
  })

  app.post('/v1/webhooks/xendit', async (request, reply) => {
    const settings = await import('../db/schema')
    const callbackHeader = request.headers['x-callback-token']
    if (provider?.verifyCallbackToken) {
      if (!provider.verifyCallbackToken(typeof callbackHeader === 'string' ? callbackHeader : undefined))
        return reply.code(401).send({ error: 'invalid callback token' })
    } else {
    const [token] = await db
      .select()
      .from(settings.settings)
      .where(eq(settings.settings.key, 'xendit_callback_token'))
      .limit(1)
    const callbackToken = request.headers['x-callback-token']
    const expectedToken = typeof token?.value === 'string' ? token.value : ''
    const supplied =
      typeof callbackToken === 'string' ? Buffer.from(callbackToken) : Buffer.alloc(0)
    const expected = Buffer.from(expectedToken)
    const validToken =
      supplied.length === expected.length &&
      supplied.length > 0 &&
      timingSafeEqual(supplied, expected)
    if (!validToken) return reply.code(401).send({ error: 'invalid callback token' })
    }
    const body = request.body as { external_id?: string; status?: string; amount?: number }
    if (!body?.external_id?.startsWith('rp-')) return { ignored: true }
    // Xendit account is shared with erpos: only rp- prefixed callbacks are ours (ignored above with 200).
    const paid = provider?.mapStatus ? provider.mapStatus(body.status) === 'paid' : body.status === 'PAID'
    if (!paid) return { ignored: true }
    if (typeof body.amount !== 'number')
      throw Object.assign(new Error('Payment amount is required'), { statusCode: 400 })
    const [payment] = await db
      .select()
      .from(settings.payments)
      .where(eq(settings.payments.externalId, body.external_id))
      .limit(1)
    if (!payment || payment.status === 'success') return { ignored: true }
    if (body.amount !== payment.amountIdr)
      throw Object.assign(new Error('Payment amount mismatch'), { statusCode: 400 })
    await db.transaction(async (tx) => {
      const [lockedPayment] = await tx
        .select()
        .from(settings.payments)
        .where(eq(settings.payments.id, payment.id))
        .for('update')
      if (!lockedPayment || lockedPayment.status === 'success') return
      const paidAt = new Date()
      const [invoice] = await tx
        .select()
        .from(invoices)
        .where(eq(invoices.id, lockedPayment.invoiceId))
        .for('update')
      if (!invoice || !['open', 'overdue'].includes(invoice.status))
        throw Object.assign(new Error('Invoice is not payable'), { statusCode: 409 })
      if (lockedPayment.amountIdr !== invoice.totalIdr || body.amount !== invoice.totalIdr)
        throw Object.assign(new Error('Payment amount does not match invoice'), { statusCode: 400 })
      await tx.update(invoices).set({ status: 'paid', paidAt }).where(eq(invoices.id, invoice.id))
      await tx
        .update(settings.payments)
        .set({ status: 'success', paidAt })
        .where(eq(settings.payments.id, lockedPayment.id))
      if (invoice.subscriptionId) {
        const [sub] = await tx
          .select()
          .from(subscriptions)
          .where(eq(subscriptions.id, invoice.subscriptionId))
          .for('update')
        if (sub && sub.status !== 'expired' && sub.status !== 'cancelled') {
          const [line] = await tx
            .select()
            .from(invoiceLines)
            .where(eq(invoiceLines.invoiceId, invoice.id))
          const upgradeInvoice = line?.description.startsWith('Prorated upgrade to ')
          const renewalDue = Boolean(
            sub.status === 'draft' ||
            (sub.currentPeriodEnd &&
              invoice.periodStart &&
              invoice.periodStart >= sub.currentPeriodEnd),
          )
          let activated = false
          if (upgradeInvoice && line.planId) {
            await tx
              .update(subscriptions)
              .set({ planId: line.planId, customPriceIdr: null, status: 'active' })
              .where(eq(subscriptions.id, sub.id))
            activated = true
          } else if (renewalDue && !sub.cancelAtPeriodEnd) {
            // A pending cancellation always wins, even if payment arrives after period end
            // before the tick. Settle only: billingTick cancels and flags refund/credit.
            // Paying a renewal invoice early only settles it. The period roll and any
            // scheduled plan/period change are applied by billingTick once the current
            // period actually ends (see rollPaidPeriods).
            const periodStarted = Boolean(
              sub.status === 'draft' || (invoice.periodStart && invoice.periodStart <= paidAt),
            )
            if (periodStarted) {
              const scheduled = sub.scheduledChange
              const appliesScheduledChange = Boolean(
                scheduled &&
                scheduled.effectiveAt &&
                invoice.periodStart &&
                new Date(scheduled.effectiveAt) <= invoice.periodStart,
              )
              await tx
                .update(subscriptions)
                .set({
                  ...(appliesScheduledChange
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
                  currentPeriodEnd: invoice.periodEnd ?? sub.currentPeriodEnd,
                })
                .where(eq(subscriptions.id, sub.id))
            } else if (sub.status !== 'active') {
              await tx
                .update(subscriptions)
                .set({ status: 'active' })
                .where(eq(subscriptions.id, sub.id))
            }
            activated = true
          }
          if (activated) {
            const [activatedPlan] = await tx
              .select()
              .from(plans)
              .where(eq(plans.id, line?.planId ?? sub.planId))
              .limit(1)
            if (activatedPlan && !activatedPlan.applicationId) {
              const bundleCredits = await tx
                .select()
                .from(invoiceLines)
                .where(eq(invoiceLines.invoiceId, invoice.id))
              for (const creditLine of bundleCredits) {
                const coveredId = creditLine.description.match(
                  /Bundle replacement credit for subscription=([0-9a-f-]{36})/i,
                )?.[1]
                if (!coveredId) continue
                const [covered] = await tx
                  .update(subscriptions)
                  .set({ status: 'cancelled', cancelledAt: paidAt })
                  .where(
                    and(
                      eq(subscriptions.id, coveredId),
                      inArray(subscriptions.status, ['active', 'past_due', 'grace_period']),
                    ),
                  )
                  .returning()
                if (covered)
                  await tx.insert(outboxEvents).values({
                    type: 'subscription.status_changed',
                    organizationId: covered.organizationId,
                    payload: {
                      subscriptionId: covered.id,
                      status: 'cancelled',
                      replacedByBundleId: sub.id,
                    },
                  })
              }
            }
            await reconcileEntitlements(tx, sub.organizationId)
            await tx.insert(outboxEvents).values({
              type: 'subscription.status_changed',
              organizationId: sub.organizationId,
              payload: { subscriptionId: sub.id, status: 'active' },
            })
          }
        }
      }
    })
    return { received: true }
  })
}
