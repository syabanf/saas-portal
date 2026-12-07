import { test } from 'node:test'
import assert from 'node:assert/strict'
import { eq, inArray, sql } from 'drizzle-orm'
import { runMigrations } from '../src/db/migrate'
import { seed } from '../src/db/seed'
import { createDb } from '../src/db/client'
import { buildApp, dbPinger } from '../src/app'
import { PLANS, ADDONS } from '../src/db/catalog'
import { plans, settings } from '../src/db/schema'

const url = process.env.DATABASE_URL

test('migrate + seed against real Postgres', { skip: !url && 'DATABASE_URL not set' }, async () => {
  await runMigrations(url!)
  await runMigrations(url!) // idempotent
  const { db, pool } = createDb(url!)
  try {
    await seed(db)
    await seed(db) // idempotent
    const count = async (q: string) => Number(((await db.execute(sql.raw(q))).rows[0] as { n: string }).n)
    assert.ok((await count(`select count(*) n from plans where code in (${PLANS.map((p) => `'${p.code}'`).join(',')})`)) === PLANS.length)
    assert.ok((await count(`select count(*) n from addons where code in (${ADDONS.map((a) => `'${a.code}'`).join(',')})`)) === ADDONS.length)
    assert.equal(await count(`select count(*) n from bundle_items`), 2)
    const tax = (await db.execute(sql`select value from settings where key = 'tax.ppn_rate_pct'`)).rows[0] as { value: number }
    assert.equal(tax.value, 11)
    const trialablePlanCodes = PLANS.filter((plan) => plan.trialDays > 0).map((plan) => plan.code)
    const trialPlans = await db.select({ code: plans.code, trialDays: plans.trialDays })
      .from(plans).where(inArray(plans.code, trialablePlanCodes))
    assert.equal(trialPlans.length, trialablePlanCodes.length)
    assert.ok(trialPlans.every((plan) => plan.trialDays === 7))

    const plan = await db.select({ id: plans.id, monthlyPriceIdr: plans.monthlyPriceIdr })
      .from(plans).where(eq(plans.code, 'agent-starter')).then((rows) => rows[0]!)
    const editedPrice = plan.monthlyPriceIdr + 123_456
    try {
      await db.update(plans).set({ monthlyPriceIdr: editedPrice }).where(eq(plans.id, plan.id))
      await seed(db)
      const reseededPlan = await db.select({ monthlyPriceIdr: plans.monthlyPriceIdr })
        .from(plans).where(eq(plans.id, plan.id)).then((rows) => rows[0]!)
      assert.equal(reseededPlan.monthlyPriceIdr, editedPrice)
    } finally {
      await db.update(plans).set({ monthlyPriceIdr: plan.monthlyPriceIdr }).where(eq(plans.id, plan.id))
    }

    const editedTaxRate = 17
    try {
      await db.update(settings).set({ value: editedTaxRate }).where(eq(settings.key, 'tax.ppn_rate_pct'))
      await seed(db)
      const reseededTax = await db.select({ value: settings.value })
        .from(settings).where(eq(settings.key, 'tax.ppn_rate_pct')).then((rows) => rows[0]!)
      assert.equal(reseededTax.value, editedTaxRate)
    } finally {
      await db.update(settings).set({ value: tax.value }).where(eq(settings.key, 'tax.ppn_rate_pct'))
    }

    await assert.rejects(
      db.execute(sql`insert into users (email) values ('Dup@Example.com'), ('dup@example.COM')`),
      (err: Error & { cause?: { constraint?: string } }) => err.cause?.constraint === 'users_email_lower_uq',
    )
    const app = buildApp({ pingDb: dbPinger(db) })
    const res = await app.inject({ method: 'GET', url: '/health' })
    assert.equal(res.statusCode, 200)
    await app.close()
  } finally {
    await pool.end()
  }
})
