export type PaymentMethod = 'virtual_account' | 'qris' | 'ewallet' | 'retail'
export type PaymentRequest = {
  externalId: string
  amountIdr: number
  methods: PaymentMethod[]
  description: string
}
export type PaymentResult = { reference: string; checkoutUrl: string }
export interface PaymentProvider {
  createPayment(request: PaymentRequest): Promise<PaymentResult>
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
