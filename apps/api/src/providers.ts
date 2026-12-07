import type { Config } from './config'
import { FakeXendit, type PaymentProvider } from './billing/payments'
import { XenditProvider } from './billing/xendit'
import { DevMailer, type Mailer } from './lib/mailer'
import { SmtpMailer } from './lib/smtp-mailer'

/** Returns undefined for fake so existing NODE_ENV-based defaults stay unchanged. */
export function createPaymentProvider(config: Config, fetchFn?: typeof fetch): PaymentProvider | undefined {
  if (config.PAYMENT_PROVIDER !== 'xendit') return undefined
  return new XenditProvider({
    secretKey: config.XENDIT_SECRET_KEY!,
    callbackToken: config.XENDIT_CALLBACK_TOKEN!,
    successRedirectUrl: config.XENDIT_SUCCESS_REDIRECT_URL,
    failureRedirectUrl: config.XENDIT_FAILURE_REDIRECT_URL,
    invoiceDurationSeconds: config.XENDIT_INVOICE_DURATION_SECONDS,
    fetch: fetchFn,
  })
}
export { FakeXendit }

export function createMailer(config: Config): Mailer {
  if (config.MAILER !== 'smtp') return new DevMailer()
  return new SmtpMailer({
    host: config.SMTP_HOST!,
    port: config.SMTP_PORT!,
    user: config.SMTP_USER!,
    pass: config.SMTP_PASS!,
    from: config.SMTP_FROM!,
  })
}
