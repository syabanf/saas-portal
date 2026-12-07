import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { linePrice, prorataUpgrade, quote } from '../src/billing/pricing'
import { DAY_MS, dunningEvent, periodEnd, transition } from '../src/billing/state-machine'
import { FakeXendit } from '../src/billing/payments'

describe('billing domain', () => {
  it('prices annual plans and custom override using integer rupiah', () => {
    assert.equal(
      linePrice({ monthlyPriceIdr: 1_000_000, annualDiscountPct: 20 }, 'annual'),
      9_600_000,
    )
    assert.equal(
      linePrice(
        { monthlyPriceIdr: 1_000_000, annualDiscountPct: 20, customPriceIdr: 125_000 },
        'monthly',
      ),
      125_000,
    )
  })
  it('sums add-ons, applies tax once, and rounds half up', () => {
    assert.deepEqual(
      quote(
        { monthlyPriceIdr: 100, annualDiscountPct: 0 },
        'monthly',
        [{ monthlyPriceIdr: 25, quantity: 2 }],
        11,
      ),
      {
        dppIdr: 150,
        ppnIdr: 17,
        totalIdr: 167,
        lines: [
          { description: 'Subscription (monthly)', amountIdr: 100 },
          { description: 'Add-on', amountIdr: 50 },
        ],
      },
    )
  })
  it('computes upgrade prorata by remaining period fraction', () =>
    assert.equal(prorataUpgrade(300_000, 15 * DAY_MS, 30 * DAY_MS), 150_000))
  it('transitions trial and dunning states against injected clock', () => {
    const now = new Date('2026-12-01T00:00:00Z')
    assert.equal(
      transition('draft', 'start_trial', now).trialEndsAt?.toISOString(),
      '2026-12-08T00:00:00.000Z',
    )
    assert.equal(
      dunningEvent('past_due', now, new Date(now.getTime() + 3 * DAY_MS)),
      'grace_elapsed',
    )
    assert.equal(transition('past_due', 'grace_elapsed', now).status, 'grace_period')
    assert.equal(
      dunningEvent('suspended', now, new Date(now.getTime() + 30 * DAY_MS)),
      'expire_elapsed',
    )
  })
  it('fake Xendit emits rp checkout requests', async () => {
    const result = await new FakeXendit().createPayment({
      externalId: 'rp-123',
      amountIdr: 10,
      methods: ['qris'],
      description: 'test',
    })
    assert.match(result.checkoutUrl, /rp-123/)
  })

  it('computes periods on the Asia/Jakarta calendar', () => {
    // Jakarta 2027-03-01 00:00 = 2027-02-28T17:00Z
    const start = new Date('2027-02-28T17:00:00Z')
    assert.equal(periodEnd(start, 'monthly').toISOString(), '2027-03-31T17:00:00.000Z')
    assert.equal(periodEnd(start, 'annual').toISOString(), '2028-02-29T17:00:00.000Z')
    // Jakarta 2027-01-31 00:00 -> 2027-02-28 Jakarta (clamped)
    const jan31 = new Date('2027-01-30T17:00:00Z')
    assert.equal(periodEnd(jan31, 'monthly').toISOString(), '2027-02-27T17:00:00.000Z')
    // Annual from Jakarta 2028-02-29 clamps to 2029-02-28
    assert.equal(
      periodEnd(new Date('2028-02-28T17:00:00Z'), 'annual').toISOString(),
      '2029-02-27T17:00:00.000Z',
    )
  })
})

