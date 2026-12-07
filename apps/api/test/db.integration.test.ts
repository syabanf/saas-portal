import { test } from 'node:test'
import assert from 'node:assert/strict'
import { sql } from 'drizzle-orm'
import { runMigrations } from '../src/db/migrate'
import { seed } from '../src/db/seed'
import { createDb } from '../src/db/client'
import { buildApp, dbPinger } from '../src/app'
import { PLANS, ADDONS } from '../src/db/catalog'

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
