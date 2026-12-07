export type SubscriptionState =
  'draft' | 'trial' | 'active' | 'past_due' | 'grace_period' | 'suspended' | 'expired' | 'cancelled'
export type SubscriptionEvent =
  | 'start_trial'
  | 'start_paid'
  | 'payment_succeeded'
  | 'invoice_due'
  | 'grace_elapsed'
  | 'suspend_elapsed'
  | 'expire_elapsed'
  | 'cancel_at_period_end'
  | 'period_ended'
export type Transition = {
  status: SubscriptionState
  trialEndsAt?: Date
  periodStart?: Date
  periodEnd?: Date
  cancelAtPeriodEnd?: boolean
  readOnlyUntil?: Date
}
export const DAY_MS = 86_400_000

/** Pure transition function. Caller supplies clock and policy durations, defaulting to product policy. */
export function transition(
  status: SubscriptionState,
  event: SubscriptionEvent,
  now: Date,
  policy = { trialDays: 7, readOnlyDays: 7, graceDays: 3, suspendDays: 7, expireDays: 30 },
): Transition {
  if (Number.isNaN(now.getTime())) throw new RangeError('Invalid clock')
  switch (`${status}:${event}`) {
    case 'draft:start_trial':
      return { status: 'trial', trialEndsAt: new Date(now.getTime() + policy.trialDays * DAY_MS) }
    case 'draft:start_paid':
      return { status: 'draft' }
    case 'draft:payment_succeeded':
    case 'trial:payment_succeeded':
    case 'past_due:payment_succeeded':
    case 'grace_period:payment_succeeded':
    case 'suspended:payment_succeeded':
      return { status: 'active' }
    case 'active:invoice_due':
    case 'past_due:invoice_due':
      return { status: 'past_due' }
    case 'past_due:grace_elapsed':
      return { status: 'grace_period' }
    case 'past_due:suspend_elapsed':
    case 'grace_period:suspend_elapsed':
      return { status: 'suspended' }
    case 'past_due:expire_elapsed':
    case 'grace_period:expire_elapsed':
    case 'suspended:expire_elapsed':
      return { status: 'expired' }
    case 'trial:period_ended':
      return {
        status: 'suspended',
        readOnlyUntil: new Date(now.getTime() + policy.readOnlyDays * DAY_MS),
      }
    case 'active:cancel_at_period_end':
      return { status: 'active', cancelAtPeriodEnd: true }
    case 'active:period_ended':
      return { status: 'cancelled' }
    case 'suspended:period_ended':
      return { status: 'expired' }
    default:
      throw new Error(`Invalid subscription transition: ${status} + ${event}`)
  }
}

export function dunningEvent(
  status: SubscriptionState,
  dueAt: Date,
  now: Date,
  policy = { graceDays: 3, suspendDays: 7, expireDays: 30 },
): SubscriptionEvent | null {
  const elapsed = Math.floor((now.getTime() - dueAt.getTime()) / DAY_MS)
  if (elapsed >= policy.expireDays && ['past_due', 'grace_period', 'suspended'].includes(status))
    return 'expire_elapsed'
  if (elapsed >= policy.suspendDays && ['past_due', 'grace_period'].includes(status))
    return 'suspend_elapsed'
  if (elapsed >= policy.graceDays && status === 'past_due') return 'grace_elapsed'
  return null
}

/** Asia/Jakarta is fixed UTC+7 (no DST), so calendar math is done on a +7h-shifted clock. */
export const JAKARTA_OFFSET_MS = 7 * 3_600_000

export function periodEnd(start: Date, period: 'monthly' | 'annual'): Date {
  const months = period === 'annual' ? 12 : 1
  const local = new Date(start.getTime() + JAKARTA_OFFSET_MS)
  const day = local.getUTCDate()
  local.setUTCDate(1)
  local.setUTCMonth(local.getUTCMonth() + months)
  const lastDay = new Date(
    Date.UTC(local.getUTCFullYear(), local.getUTCMonth() + 1, 0),
  ).getUTCDate()
  local.setUTCDate(Math.min(day, lastDay))
  return new Date(local.getTime() - JAKARTA_OFFSET_MS)
}
