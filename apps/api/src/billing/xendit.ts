import { timingSafeEqual } from 'node:crypto'
import type {
  PaymentProvider,
  PaymentRequest,
  PaymentResult,
  ProviderPaymentStatus,
} from './payments'

/*
 * Real Xendit adapter (Invoice API v2).
 * NOTE: the Xendit account is shared with erpos. Only callbacks whose external_id
 * starts with `rp-` belong to Reddie; the webhook answers all others with
 * 200 {ignored:true} so Xendit does not retry them against us.
 */
export interface XenditOptions {
  secretKey: string
  callbackToken: string
  successRedirectUrl?: string
  failureRedirectUrl?: string
  invoiceDurationSeconds?: number
  baseUrl?: string
  fetch?: typeof fetch
}

const METHOD_MAP: Record<PaymentRequest['methods'][number], string[]> = {
  virtual_account: ['BCA', 'BNI', 'BRI', 'MANDIRI', 'PERMATA', 'BSI'],
  qris: ['QRIS'],
  ewallet: ['OVO', 'DANA', 'SHOPEEPAY', 'LINKAJA'],
  retail: ['ALFAMART', 'INDOMARET'],
}

export class XenditProvider implements PaymentProvider {
  private readonly fetchFn: typeof fetch
  private readonly baseUrl: string
  constructor(private readonly opts: XenditOptions) {
    if (!opts.secretKey) throw new Error('XENDIT_SECRET_KEY is required')
    if (!opts.callbackToken) throw new Error('XENDIT_CALLBACK_TOKEN is required')
    this.fetchFn = opts.fetch ?? fetch
    this.baseUrl = (opts.baseUrl ?? 'https://api.xendit.co').replace(/\/$/, '')
  }

  async createPayment(request: PaymentRequest): Promise<PaymentResult> {
    if (!request.externalId.startsWith('rp-'))
      throw new Error('Reddie payment external IDs must start with rp-')
    const body: Record<string, unknown> = {
      external_id: request.externalId,
      amount: request.amountIdr,
      currency: 'IDR',
      description: request.description,
      payment_methods: request.methods.flatMap((m) => METHOD_MAP[m] ?? []),
    }
    if (request.payerEmail) body.payer_email = request.payerEmail
    if (this.opts.successRedirectUrl) body.success_redirect_url = this.opts.successRedirectUrl
    if (this.opts.failureRedirectUrl) body.failure_redirect_url = this.opts.failureRedirectUrl
    if (this.opts.invoiceDurationSeconds) body.invoice_duration = this.opts.invoiceDurationSeconds
    const res = await this.fetchFn(`${this.baseUrl}/v2/invoices`, {
      method: 'POST',
      headers: {
        authorization: `Basic ${Buffer.from(`${this.opts.secretKey}:`).toString('base64')}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify(body),
    })
    if (!res.ok) throw new Error(`Xendit create invoice failed: HTTP ${res.status}`)
    const data = (await res.json()) as { id?: string; invoice_url?: string }
    if (!data.id || !data.invoice_url) throw new Error('Xendit create invoice: malformed response')
    return { reference: data.id, checkoutUrl: data.invoice_url }
  }

  verifyCallbackToken(token: string | undefined): boolean {
    const supplied = Buffer.from(token ?? '')
    const expected = Buffer.from(this.opts.callbackToken)
    return supplied.length > 0 && supplied.length === expected.length && timingSafeEqual(supplied, expected)
  }

  mapStatus(status: string | undefined): ProviderPaymentStatus {
    if (status === 'PAID' || status === 'SETTLED') return 'paid'
    if (status === 'EXPIRED') return 'expired'
    return 'pending'
  }
}
