import type {
  BillingPeriod,
  InvoiceStatus,
  PaymentMethod,
  PaymentStatus,
  SubscriptionStatus,
} from '@scp/types'

// Values mirror the shared domain types in @scp/types; `satisfies` keeps them in sync at compile time.
export const SUBSCRIPTION_STATUS_VALUES = [
  'draft', 'trial', 'active', 'past_due', 'grace_period', 'suspended', 'expired', 'cancelled',
] as const satisfies readonly SubscriptionStatus[]
export const BILLING_PERIOD_VALUES = ['monthly', 'annual'] as const satisfies readonly BillingPeriod[]
export const INVOICE_STATUS_VALUES = ['draft', 'open', 'paid', 'overdue', 'void'] as const satisfies readonly InvoiceStatus[]
export const PAYMENT_STATUS_VALUES = ['pending', 'success', 'failed', 'expired', 'refunded'] as const satisfies readonly PaymentStatus[]
export const PAYMENT_METHOD_VALUES = ['virtual_account', 'ewallet', 'qris', 'card', 'retail'] as const satisfies readonly PaymentMethod[]
export const MEMBER_ROLE_VALUES = ['owner', 'admin', 'member'] as const
export const ORG_STATUS_VALUES = ['active', 'suspended', 'pending'] as const
export const ACCESS_POLICY_VALUES = ['subscription', 'free', 'manual'] as const
export const PLAN_TIER_VALUES = ['starter', 'basic', 'standard', 'pro', 'enterprise', 'bundle'] as const

// Exhaustiveness: every SubscriptionStatus must be present.
type Missing<T, U extends readonly unknown[]> = Exclude<T, U[number]>
const _subAll: Missing<SubscriptionStatus, typeof SUBSCRIPTION_STATUS_VALUES> extends never ? true : never = true
const _invAll: Missing<InvoiceStatus, typeof INVOICE_STATUS_VALUES> extends never ? true : never = true
export const __enumChecks = [_subAll, _invAll]
