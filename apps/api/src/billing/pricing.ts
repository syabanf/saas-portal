/** Billing math uses integer rupiah. Each line is rounded half up before totals are summed. */
export type PricePlan = {
  monthlyPriceIdr: number
  annualDiscountPct: number
  customPriceIdr?: number | null
}
export type PriceAddon = { monthlyPriceIdr: number; quantity?: number }
export type PriceQuote = {
  dppIdr: number
  ppnIdr: number
  totalIdr: number
  lines: { description: string; amountIdr: number }[]
}

export function roundHalfUp(value: number): number {
  if (!Number.isFinite(value)) throw new RangeError('Amount must be finite')
  return Math.floor(value + 0.5)
}

export function linePrice(plan: PricePlan, period: 'monthly' | 'annual'): number {
  const monthly = plan.customPriceIdr ?? plan.monthlyPriceIdr
  if (!Number.isSafeInteger(monthly) || monthly < 0)
    throw new RangeError('Price must be a non-negative integer rupiah amount')
  if (period === 'monthly') return monthly
  if (plan.annualDiscountPct < 0 || plan.annualDiscountPct > 100)
    throw new RangeError('Annual discount must be between 0 and 100')
  return roundHalfUp(12 * monthly * (1 - plan.annualDiscountPct / 100))
}

export function prorataUpgrade(
  monthlyDifferenceIdr: number,
  remainingMs: number,
  periodMs: number,
): number {
  if (
    ![monthlyDifferenceIdr, remainingMs, periodMs].every(Number.isFinite) ||
    monthlyDifferenceIdr < 0 ||
    remainingMs < 0 ||
    periodMs <= 0
  )
    throw new RangeError('Invalid prorata inputs')
  return roundHalfUp((monthlyDifferenceIdr * remainingMs) / periodMs)
}

export function quote(
  plan: PricePlan,
  period: 'monthly' | 'annual',
  addons: PriceAddon[] = [],
  ppnRatePct = 11,
): PriceQuote {
  if (!Number.isFinite(ppnRatePct) || ppnRatePct < 0) throw new RangeError('Invalid tax rate')
  const lines = [
    { description: `Subscription (${period})`, amountIdr: linePrice(plan, period) },
    ...addons.map((a) => {
      if (!Number.isSafeInteger(a.monthlyPriceIdr) || a.monthlyPriceIdr < 0)
        throw new RangeError('Add-on price must be a non-negative integer')
      const multiplier = a.quantity ?? 1
      if (!Number.isSafeInteger(multiplier) || multiplier < 1)
        throw new RangeError('Add-on quantity must be a positive integer')
      return {
        description: 'Add-on',
        amountIdr: a.monthlyPriceIdr * multiplier * (period === 'annual' ? 12 : 1),
      }
    }),
  ]
  const dppIdr = lines.reduce((sum, line) => sum + line.amountIdr, 0)
  const ppnIdr = roundHalfUp((dppIdr * ppnRatePct) / 100)
  return { dppIdr, ppnIdr, totalIdr: dppIdr + ppnIdr, lines }
}
