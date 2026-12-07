import { loadConfig } from '../config'
import { createDb } from '../db/client'
import { billingTick } from './service'

const config = loadConfig()
const { db, pool } = createDb(config.DATABASE_URL)
try {
  const arg = process.argv.find((value) => value.startsWith('--now='))?.slice('--now='.length)
  const now = arg ? new Date(arg) : new Date()
  if (Number.isNaN(now.getTime())) throw new Error('Invalid --now timestamp')
  console.log(JSON.stringify(await billingTick(db, now)))
} finally {
  await pool.end()
}
