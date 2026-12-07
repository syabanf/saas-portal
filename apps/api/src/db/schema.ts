import { sql } from 'drizzle-orm'
import {
  bigint,
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  smallint,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core'
import {
  ACCESS_POLICY_VALUES,
  BILLING_PERIOD_VALUES,
  INVOICE_STATUS_VALUES,
  MEMBER_ROLE_VALUES,
  ORG_STATUS_VALUES,
  PAYMENT_METHOD_VALUES,
  PAYMENT_STATUS_VALUES,
  PLAN_TIER_VALUES,
  SUBSCRIPTION_STATUS_VALUES,
} from './enums'

export const subscriptionStatus = pgEnum('subscription_status', SUBSCRIPTION_STATUS_VALUES)
export const billingPeriod = pgEnum('billing_period', BILLING_PERIOD_VALUES)
export const invoiceStatus = pgEnum('invoice_status', INVOICE_STATUS_VALUES)
export const paymentStatus = pgEnum('payment_status', PAYMENT_STATUS_VALUES)
export const paymentMethod = pgEnum('payment_method', PAYMENT_METHOD_VALUES)
export const memberRole = pgEnum('member_role', MEMBER_ROLE_VALUES)
export const orgStatus = pgEnum('org_status', ORG_STATUS_VALUES)
export const accessPolicy = pgEnum('access_policy', ACCESS_POLICY_VALUES)
export const planTier = pgEnum('plan_tier', PLAN_TIER_VALUES)

const id = () => uuid().primaryKey().defaultRandom()
const createdAt = () => timestamp({ withTimezone: true }).notNull().defaultNow()
const updatedAt = () =>
  timestamp({ withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date())
const ts = () => timestamp({ withTimezone: true })
/** Integer rupiah. */
const idr = () => bigint({ mode: 'number' })
type Quotas = Record<string, number | boolean | null>

// ---------- identity ----------
export const users = pgTable(
  'users',
  {
    id: id(),
    email: text().notNull(),
    name: text(),
    /** Optional E.164 phone captured at signup. */
    phone: text(),
    /** Business name captured at signup; prefills the first organization. */
    businessName: text(),
    passwordHash: text(),
    googleSub: text(),
    emailVerifiedAt: ts(),
    isPlatformAdmin: boolean().notNull().default(false),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('users_email_lower_uq').on(sql`lower(${t.email})`),
    uniqueIndex('users_google_sub_uq').on(t.googleSub),
  ],
)

export const sessions = pgTable(
  'sessions',
  {
    id: id(),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    tokenHash: text().notNull(),
    userAgent: text(),
    ip: text(),
    expiresAt: ts().notNull(),
    revokedAt: ts(),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('sessions_token_hash_uq').on(t.tokenHash),
    index('sessions_user_idx').on(t.userId),
  ],
)

export const emailTokens = pgTable('email_tokens', {
  id: id(),
  userId: uuid().notNull().references(() => users.id, { onDelete: 'cascade' }),
  purpose: text().notNull(), // verify_email | reset_password
  tokenHash: text().notNull(),
  attempts: integer().notNull().default(0),
  expiresAt: ts().notNull(),
  usedAt: ts(),
  createdAt: createdAt(),
}, (t) => [uniqueIndex('email_tokens_token_hash_uq').on(t.tokenHash), index('email_tokens_user_idx').on(t.userId)])

// ---------- organizations ----------
export const organizations = pgTable(
  'organizations',
  {
    id: id(),
    name: text().notNull(),
    /** Business / display name shown in the portal (falls back to name). */
    displayName: text(),
    legalName: text(),
    npwp: text(),
    billingAddress: text(),
    financeEmail: text(),
    status: orgStatus().notNull().default('active'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index('organizations_status_idx').on(t.status)],
)

export const members = pgTable(
  'members',
  {
    id: id(),
    organizationId: uuid()
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    role: memberRole().notNull().default('member'),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('members_org_user_uq').on(t.organizationId, t.userId),
    index('members_user_idx').on(t.userId),
  ],
)

// ---------- catalog ----------
export const applications = pgTable(
  'applications',
  {
    id: id(),
    key: text().notNull(),
    name: text().notNull(),
    description: text(),
    callbackUrl: text(),
    provisioningUrl: text(),
    webhookSecretRef: text(),
    accessPolicy: accessPolicy().notNull().default('subscription'),
    active: boolean().notNull().default(true),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex('applications_key_uq').on(t.key)],
)

export const memberAppAccess = pgTable(
  'member_app_access',
  {
    memberId: uuid()
      .notNull()
      .references(() => members.id, { onDelete: 'cascade' }),
    applicationId: uuid()
      .notNull()
      .references(() => applications.id, { onDelete: 'cascade' }),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ columns: [t.memberId, t.applicationId] }),
    index('member_app_access_app_idx').on(t.applicationId),
  ],
)

export const invitations = pgTable(
  'invitations',
  {
    id: id(),
    organizationId: uuid()
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    email: text().notNull(),
    role: memberRole().notNull().default('member'),
    applicationIds: jsonb().$type<string[]>().notNull().default([]),
    tokenHash: text().notNull(),
    invitedByUserId: uuid().references(() => users.id, { onDelete: 'set null' }),
    expiresAt: ts().notNull(),
    acceptedAt: ts(),
    revokedAt: ts(),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('invitations_token_hash_uq').on(t.tokenHash),
    index('invitations_org_idx').on(t.organizationId),
    index('invitations_invited_by_idx').on(t.invitedByUserId),
  ],
)

export const plans = pgTable(
  'plans',
  {
    id: id(),
    applicationId: uuid().references(() => applications.id, { onDelete: 'restrict' }), // null = bundle
    code: text().notNull(),
    name: text().notNull(),
    tier: planTier().notNull(),
    monthlyPriceIdr: idr().notNull().default(0),
    annualDiscountPct: smallint().notNull().default(20),
    quotas: jsonb().$type<Quotas>().notNull().default({}),
    features: jsonb().$type<string[]>().notNull().default([]),
    trialDays: integer().notNull().default(0),
    isCustom: boolean().notNull().default(false),
    active: boolean().notNull().default(true),
    sortOrder: integer().notNull().default(0),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('plans_code_uq').on(t.code),
    index('plans_application_idx').on(t.applicationId),
    index('plans_active_idx').on(t.active),
  ],
)

export const bundleItems = pgTable(
  'bundle_items',
  {
    bundlePlanId: uuid()
      .notNull()
      .references(() => plans.id, { onDelete: 'cascade' }),
    planId: uuid()
      .notNull()
      .references(() => plans.id, { onDelete: 'restrict' }),
  },
  (t) => [
    primaryKey({ columns: [t.bundlePlanId, t.planId] }),
    index('bundle_items_plan_idx').on(t.planId),
  ],
)

export const addons = pgTable(
  'addons',
  {
    id: id(),
    applicationId: uuid().references(() => applications.id, { onDelete: 'restrict' }),
    code: text().notNull(),
    name: text().notNull(),
    quotaKey: text().notNull(),
    quotaAmount: integer().notNull(),
    monthlyPriceIdr: idr().notNull(),
    active: boolean().notNull().default(true),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('addons_code_uq').on(t.code),
    index('addons_application_idx').on(t.applicationId),
  ],
)

// ---------- subscriptions ----------
export type ScheduledChange = {
  planId?: string
  billingPeriod?: 'monthly' | 'annual'
  effectiveAt: string
} | null

export const subscriptions = pgTable(
  'subscriptions',
  {
    id: id(),
    organizationId: uuid()
      .notNull()
      .references(() => organizations.id, { onDelete: 'restrict' }),
    planId: uuid()
      .notNull()
      .references(() => plans.id, { onDelete: 'restrict' }),
    status: subscriptionStatus().notNull().default('draft'),
    billingPeriod: billingPeriod().notNull().default('monthly'),
    currentPeriodStart: ts(),
    currentPeriodEnd: ts(),
    trialEndsAt: ts(),
    customPriceIdr: idr(),
    scheduledChange: jsonb().$type<ScheduledChange>(),
    cancelAtPeriodEnd: boolean().notNull().default(false),
    cancelledAt: ts(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('subscriptions_org_idx').on(t.organizationId),
    index('subscriptions_plan_idx').on(t.planId),
    index('subscriptions_status_idx').on(t.status),
    index('subscriptions_period_end_idx').on(t.currentPeriodEnd),
  ],
)

export const subscriptionAddons = pgTable(
  'subscription_addons',
  {
    id: id(),
    subscriptionId: uuid()
      .notNull()
      .references(() => subscriptions.id, { onDelete: 'cascade' }),
    addonId: uuid()
      .notNull()
      .references(() => addons.id, { onDelete: 'restrict' }),
    quantity: integer().notNull().default(1),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('subscription_addons_sub_addon_uq').on(t.subscriptionId, t.addonId),
    index('subscription_addons_addon_idx').on(t.addonId),
  ],
)

export const entitlements = pgTable(
  'entitlements',
  {
    id: id(),
    organizationId: uuid()
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    applicationId: uuid()
      .notNull()
      .references(() => applications.id, { onDelete: 'cascade' }),
    quotas: jsonb().$type<Quotas>().notNull().default({}),
    version: integer().notNull().default(1),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('entitlements_org_app_uq').on(t.organizationId, t.applicationId),
    index('entitlements_app_idx').on(t.applicationId),
  ],
)

export const usageReports = pgTable(
  'usage_reports',
  {
    id: id(),
    organizationId: uuid()
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    applicationId: uuid()
      .notNull()
      .references(() => applications.id, { onDelete: 'cascade' }),
    usage: jsonb().$type<Record<string, number>>().notNull(),
    reportedAt: ts().notNull().defaultNow(),
  },
  (t) => [
    index('usage_reports_org_app_idx').on(t.organizationId, t.applicationId, t.reportedAt),
    index('usage_reports_app_idx').on(t.applicationId),
  ],
)

export const appTenants = pgTable(
  'app_tenants',
  {
    id: id(),
    organizationId: uuid()
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    applicationId: uuid()
      .notNull()
      .references(() => applications.id, { onDelete: 'cascade' }),
    externalTenantId: text(),
    status: text().notNull().default('pending'), // pending | provisioning | active | suspended | failed
    lastError: text(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('app_tenants_org_app_uq').on(t.organizationId, t.applicationId),
    index('app_tenants_app_idx').on(t.applicationId),
    index('app_tenants_status_idx').on(t.status),
  ],
)

// ---------- billing ----------
/** Gapless invoice numbering: one row per year, incremented with SELECT ... FOR UPDATE inside the issuing tx. */
export const invoiceCounters = pgTable('invoice_counters', {
  year: integer().primaryKey(),
  lastValue: integer().notNull().default(0),
})

export const invoices = pgTable(
  'invoices',
  {
    id: id(),
    number: text(), // assigned on issue (INV-YYYY-NNNN), null while draft
    organizationId: uuid()
      .notNull()
      .references(() => organizations.id, { onDelete: 'restrict' }),
    subscriptionId: uuid().references(() => subscriptions.id, { onDelete: 'set null' }),
    status: invoiceStatus().notNull().default('draft'),
    dppIdr: idr().notNull().default(0),
    ppnIdr: idr().notNull().default(0),
    totalIdr: idr().notNull().default(0),
    taxRatePct: smallint().notNull().default(11),
    periodStart: ts(),
    periodEnd: ts(),
    dueAt: ts(),
    issuedAt: ts(),
    paidAt: ts(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('invoices_number_uq').on(t.number),
    uniqueIndex('invoices_subscription_period_uq')
      .on(t.subscriptionId, t.periodStart)
      .where(
        sql`${t.subscriptionId} is not null and ${t.periodStart} is not null and ${t.status} <> 'void'`,
      ),
    index('invoices_org_idx').on(t.organizationId),
    index('invoices_subscription_idx').on(t.subscriptionId),
    index('invoices_status_idx').on(t.status),
  ],
)

export const invoiceLines = pgTable(
  'invoice_lines',
  {
    id: id(),
    invoiceId: uuid()
      .notNull()
      .references(() => invoices.id, { onDelete: 'cascade' }),
    description: text().notNull(),
    quantity: integer().notNull().default(1),
    unitPriceIdr: idr().notNull(),
    amountIdr: idr().notNull(),
    planId: uuid().references(() => plans.id, { onDelete: 'set null' }),
    addonId: uuid().references(() => addons.id, { onDelete: 'set null' }),
  },
  (t) => [
    index('invoice_lines_invoice_idx').on(t.invoiceId),
    index('invoice_lines_plan_idx').on(t.planId),
    index('invoice_lines_addon_idx').on(t.addonId),
  ],
)

export const payments = pgTable(
  'payments',
  {
    id: id(),
    invoiceId: uuid()
      .notNull()
      .references(() => invoices.id, { onDelete: 'restrict' }),
    provider: text().notNull().default('xendit'),
    externalId: text().notNull(), // rp-<uuid>
    providerReference: text(),
    method: paymentMethod(),
    status: paymentStatus().notNull().default('pending'),
    amountIdr: idr().notNull(),
    checkoutUrl: text(),
    raw: jsonb(),
    paidAt: ts(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('payments_external_id_uq').on(t.externalId),
    index('payments_invoice_idx').on(t.invoiceId),
    index('payments_status_idx').on(t.status),
    check('payments_external_id_prefix_ck', sql`${t.externalId} LIKE 'rp-%'`),
  ],
)

// ---------- integration / ops ----------
export const outboxEvents = pgTable(
  'outbox_events',
  {
    id: id(),
    type: text().notNull(),
    organizationId: uuid().references(() => organizations.id, { onDelete: 'set null' }),
    applicationId: uuid().references(() => applications.id, { onDelete: 'set null' }),
    payload: jsonb().notNull(),
    status: text().notNull().default('pending'), // pending | dispatched | failed
    attempts: integer().notNull().default(0),
    availableAt: ts().notNull().defaultNow(),
    dispatchedAt: ts(),
    createdAt: createdAt(),
  },
  (t) => [
    index('outbox_events_status_available_idx').on(t.status, t.availableAt),
    index('outbox_events_org_idx').on(t.organizationId),
    index('outbox_events_app_idx').on(t.applicationId),
  ],
)

export const webhookDeliveries = pgTable(
  'webhook_deliveries',
  {
    id: id(),
    outboxEventId: uuid().references(() => outboxEvents.id, { onDelete: 'cascade' }),
    applicationId: uuid().references(() => applications.id, { onDelete: 'set null' }),
    direction: text().notNull().default('outbound'), // outbound | inbound (e.g. xendit)
    url: text(),
    status: text().notNull().default('pending'), // pending | success | failed | retrying
    attempt: integer().notNull().default(0),
    responseStatus: integer(),
    responseBody: text(),
    nextRetryAt: ts(),
    createdAt: createdAt(),
  },
  (t) => [
    index('webhook_deliveries_event_idx').on(t.outboxEventId),
    index('webhook_deliveries_app_idx').on(t.applicationId),
    index('webhook_deliveries_status_idx').on(t.status),
  ],
)

export const auditLogs = pgTable(
  'audit_logs',
  {
    id: id(),
    actorUserId: uuid().references(() => users.id, { onDelete: 'set null' }),
    organizationId: uuid().references(() => organizations.id, { onDelete: 'set null' }),
    action: text().notNull(),
    targetType: text(),
    targetId: text(),
    metadata: jsonb().notNull().default({}),
    ip: text(),
    createdAt: createdAt(),
  },
  (t) => [
    index('audit_logs_actor_idx').on(t.actorUserId),
    index('audit_logs_org_created_idx').on(t.organizationId, t.createdAt),
  ],
)

export const settings = pgTable('settings', {
  key: text().primaryKey(),
  value: jsonb().notNull(),
  updatedAt: updatedAt(),
})
