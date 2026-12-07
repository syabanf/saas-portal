import { z } from 'zod'

const ConfigSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  HOST: z.string().default('0.0.0.0'),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  DATABASE_URL: z.string().url(),
  APP_URL: z.string().url().default('http://localhost:5173'),
  /** Defaults to true in production. */
  COOKIE_SECURE: z.enum(['true', 'false']).optional().transform((v) => (v === undefined ? undefined : v === 'true')),
  SESSION_TTL_DAYS: z.coerce.number().int().min(1).max(365).default(30),
  GOOGLE_CLIENT_ID: z.string().min(1).optional(),
  /** Trust X-Forwarded-For (set true only behind a reverse proxy like nginx). */
  TRUST_PROXY: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  PAYMENT_PROVIDER: z.enum(['fake', 'xendit']).default('fake'),
  XENDIT_SECRET_KEY: z.string().optional(),
  XENDIT_CALLBACK_TOKEN: z.string().optional(),
  XENDIT_SUCCESS_REDIRECT_URL: z.string().url().optional(),
  XENDIT_FAILURE_REDIRECT_URL: z.string().url().optional(),
  XENDIT_INVOICE_DURATION_SECONDS: z.coerce.number().int().min(1).optional(),
  MAILER: z.enum(['dev', 'smtp']).default('dev'),
  SMTP_HOST: z.string().optional(),
  SMTP_PORT: z.coerce.number().int().min(1).max(65535).optional(),
  SMTP_USER: z.string().optional(),
  SMTP_PASS: z.string().optional(),
  SMTP_FROM: z.string().optional(),
}).superRefine((c, ctx) => {
  const req = (keys: string[], why: string) => {
    for (const k of keys)
      if (!(c as Record<string, unknown>)[k]) ctx.addIssue({ code: 'custom', path: [k], message: `required when ${why}` })
  }
  if (c.PAYMENT_PROVIDER === 'xendit') req(['XENDIT_SECRET_KEY', 'XENDIT_CALLBACK_TOKEN'], 'PAYMENT_PROVIDER=xendit')
  if (c.MAILER === 'smtp') req(['SMTP_HOST', 'SMTP_PORT', 'SMTP_USER', 'SMTP_PASS', 'SMTP_FROM'], 'MAILER=smtp')
}).transform((c) => ({ ...c, COOKIE_SECURE: c.COOKIE_SECURE ?? c.NODE_ENV === 'production' }))

export type Config = z.output<typeof ConfigSchema>

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const cleaned = Object.fromEntries(Object.entries(env).filter(([, v]) => v !== ''))
  const parsed = ConfigSchema.safeParse(cleaned)
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')
    throw new Error(`Invalid configuration: ${issues}`)
  }
  return parsed.data
}
