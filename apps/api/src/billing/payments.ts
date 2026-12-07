export type PaymentMethod = 'virtual_account' | 'qris' | 'ewallet' | 'retail'
export type PaymentRequest = {
  externalId: string
  amountIdr: number
  methods: PaymentMethod[]
  description: string
  /** Optional; forwarded to providers that support it (Xendit payer_email). */
  payerEmail?: string
}
export type ProviderPaymentStatus = 'paid' | 'expired' | 'pending'
export type PaymentResult = { reference: string; checkoutUrl: string }
export interface PaymentProvider {
  createPayment(request: PaymentRequest): Promise<PaymentResult>
  /** Optional webhook token check. When absent the webhook uses the DB setting. */
  verifyCallbackToken?(token: string | undefined): boolean
  /** Optional provider status mapping. When absent only PAID counts as paid. */
  mapStatus?(status: string | undefined): ProviderPaymentStatus
}
/** Deterministic provider for local development and tests. */
export class FakeXendit implements PaymentProvider {
  async createPayment(request: PaymentRequest): Promise<PaymentResult> {
    if (!request.externalId.startsWith('rp-'))
      throw new Error('Reddie payment external IDs must start with rp-')
    return {
      reference: `fake-${request.externalId}`,
      checkoutUrl: `https://checkout.invalid/${encodeURIComponent(request.externalId)}`,
    }
  }
}
export function isReddieExternalId(value: unknown): value is string {
  return typeof value === 'string' && /^rp-[0-9a-f-]{36}$/i.test(value)
}
