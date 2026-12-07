import { test } from 'node:test'
import assert from 'node:assert/strict'
import { runMigrations } from '../src/db/migrate'
import { createDb } from '../src/db/client'
import { nextInvoiceNumber } from '../src/billing/service'
import { sql } from 'drizzle-orm'

const url = process.env.DATABASE_URL
test(
  'invoice numbering is gapless under concurrent transactions',
  { skip: !url && 'DATABASE_URL not set' },
  async () => {
    await runMigrations(url!)
    const { db, pool } = createDb(url!)
    const year = 2098
    try {
      await db.execute(sql`delete from invoice_counters where year = ${year}`)
      const numbers = await Promise.all(
        Array.from({ length: 12 }, () => db.transaction((tx) => nextInvoiceNumber(tx, year))),
      )
      assert.deepEqual(
        numbers.map((value) => Number(value.slice(-5))).sort((a, b) => a - b),
        Array.from({ length: 12 }, (_, index) => index + 1),
      )
    } finally {
      await db.execute(sql`delete from invoice_counters where year = ${year}`)
      await pool.end()
    }
  },
)
