import { fileURLToPath } from 'node:url'
import path from 'node:path'
import { migrate } from 'drizzle-orm/node-postgres/migrator'
import { createDb } from './client'

/** Resolves ./drizzle relative to the package root for both src/ (tsx) and dist/ (built). */
export function migrationsFolder(): string {
  const here = path.dirname(fileURLToPath(import.meta.url))
  const root = here.endsWith(`${path.sep}db`) ? path.resolve(here, '../..') : path.resolve(here, '..')
  return path.join(root, 'drizzle')
}

export async function runMigrations(databaseUrl: string): Promise<void> {
  const { db, pool } = createDb(databaseUrl)
  try {
    await migrate(db, { migrationsFolder: migrationsFolder() })
  } finally {
    await pool.end()
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const url = process.env.DATABASE_URL
  if (!url) throw new Error('DATABASE_URL is required')
  await runMigrations(url)
  console.log('migrations applied')
}
