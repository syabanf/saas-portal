export type Quotas = Record<string, number | boolean | null>
export type QuotaAddon = { quotaKey: string; quotaAmount: number; quantity: number }
/** Numeric quota keys add; boolean/string-like values are inherited from plan unchanged. */
export function effectiveQuotas(plan: Quotas, addons: QuotaAddon[]): Quotas {
  const result = { ...plan }
  for (const addon of addons) {
    const base = result[addon.quotaKey]
    result[addon.quotaKey] =
      (typeof base === 'number' ? base : 0) + addon.quotaAmount * addon.quantity
  }
  return result
}
export function nextEntitlementVersion(previous: number | null, quotasChanged: boolean): number {
  if (previous !== null && (!Number.isSafeInteger(previous) || previous < 1))
    throw new RangeError('Invalid entitlement version')
  return previous === null ? 1 : quotasChanged ? previous + 1 : previous
}
