/** Initial catalog from PRD §7. Prices are placeholders, editable in admin. Integer rupiah. */
export const APPLICATIONS = [
  { key: 'reddie-agent', name: 'Reddie Agent', description: 'AI agent workspace' },
  { key: 'reddie-erp', name: 'Reddie OS ERP', description: 'ERP suite' },
] as const

type Tier = 'starter' | 'basic' | 'standard' | 'pro' | 'enterprise' | 'bundle'
export interface PlanSeed {
  app: 'reddie-agent' | 'reddie-erp' | null
  code: string
  name: string
  tier: Tier
  monthlyPriceIdr: number
  quotas: Record<string, number | boolean | null>
  features: string[]
  trialDays: number
  isCustom: boolean
  sortOrder: number
}

export const PLANS: PlanSeed[] = [
  { app: 'reddie-agent', code: 'agent-starter', name: 'Starter', tier: 'starter', monthlyPriceIdr: 1_000_000, quotas: { agents: 1, ai_messages: 1000 }, features: [], trialDays: 14, isCustom: false, sortOrder: 1 },
  { app: 'reddie-agent', code: 'agent-pro', name: 'Pro', tier: 'pro', monthlyPriceIdr: 2_000_000, quotas: { agents: 5, ai_messages: 5000, api_integration: true, telegram: true }, features: ['API integration', 'Telegram'], trialDays: 14, isCustom: false, sortOrder: 2 },
  { app: 'reddie-agent', code: 'agent-enterprise', name: 'Enterprise', tier: 'enterprise', monthlyPriceIdr: 0, quotas: { agents: 10, sso: true, sla: true, dedicated_container: true }, features: ['SSO', 'SLA', 'Dedicated container'], trialDays: 0, isCustom: true, sortOrder: 3 },
  { app: 'reddie-erp', code: 'erp-basic', name: 'Basic', tier: 'basic', monthlyPriceIdr: 499_000, quotas: { users: 10, storage_gb: 50, outlets: 1 }, features: ['Lite modules'], trialDays: 14, isCustom: false, sortOrder: 1 },
  { app: 'reddie-erp', code: 'erp-standard', name: 'Standard', tier: 'standard', monthlyPriceIdr: 1_999_000, quotas: { users: 50, storage_gb: 500, outlets: 3 }, features: ['Finance', 'CRM', 'HR', 'Inventory', 'Procurement'], trialDays: 14, isCustom: false, sortOrder: 2 },
  { app: 'reddie-erp', code: 'erp-pro', name: 'Pro', tier: 'pro', monthlyPriceIdr: 5_999_000, quotas: { users: 250, storage_gb: 1000, outlets: 10, multi_branch: true, api: true }, features: ['Full ERP', 'Multi branch', 'API'], trialDays: 14, isCustom: false, sortOrder: 3 },
  { app: null, code: 'bundle-agent-erp', name: 'Agent + ERP', tier: 'bundle', monthlyPriceIdr: 24_999_000, quotas: { users: null, multi_company: true, white_label: true }, features: ['Unlimited users', 'Multi company', 'White label'], trialDays: 0, isCustom: true, sortOrder: 1 },
]

export const BUNDLE_ITEMS: Record<string, string[]> = {
  'bundle-agent-erp': ['agent-enterprise', 'erp-pro'],
}

export const ADDONS = [
  { app: 'reddie-agent', code: 'agent-extra-agent', name: '+1 agent', quotaKey: 'agents', quotaAmount: 1, monthlyPriceIdr: 300_000 },
  { app: 'reddie-agent', code: 'agent-ai-message-pack', name: 'AI message pack (+1.000)', quotaKey: 'ai_messages', quotaAmount: 1000, monthlyPriceIdr: 150_000 },
  { app: 'reddie-erp', code: 'erp-extra-10-users', name: '+10 user ERP', quotaKey: 'users', quotaAmount: 10, monthlyPriceIdr: 250_000 },
  { app: 'reddie-erp', code: 'erp-extra-100gb', name: '+100 GB storage', quotaKey: 'storage_gb', quotaAmount: 100, monthlyPriceIdr: 100_000 },
  { app: 'reddie-erp', code: 'erp-extra-outlet', name: '+1 outlet', quotaKey: 'outlets', quotaAmount: 1, monthlyPriceIdr: 200_000 },
] as const

export const DEFAULT_SETTINGS: Record<string, unknown> = {
  'tax.ppn_rate_pct': 11,
  'billing.annual_discount_pct': 20,
  'billing.invoice_due_days': 7,
  'dunning.reminder_days_before_due': [7, 3, 1],
  'dunning.past_due_to_grace_days': 3,
  'dunning.grace_to_suspended_days': 7,
  'dunning.suspended_to_expired_days': 30,
  'issuer': { legalName: 'PT WIT', npwp: '', address: '', email: 'billing@wit.id' },
}
