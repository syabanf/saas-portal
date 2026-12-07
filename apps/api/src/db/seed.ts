import { fileURLToPath } from 'node:url'
import path from 'node:path'
import { eq } from 'drizzle-orm'
import { createDb, type Db } from './client'
import { addons, applications, bundleItems, plans, settings } from './schema'
import { ADDONS, APPLICATIONS, BUNDLE_ITEMS, DEFAULT_SETTINGS, PLANS } from './catalog'

/** Idempotent: inserts catalog defaults only when missing, preserving admin edits. */
export async function seed(db: Db): Promise<void> {
  await db.transaction(async (tx) => {
    const appIds = new Map<string, string>()
    for (const a of APPLICATIONS) {
      await tx.insert(applications).values(a).onConflictDoNothing({ target: applications.key })
      const [row] = await tx.select({ id: applications.id }).from(applications).where(eq(applications.key, a.key))
      appIds.set(a.key, row!.id)
    }
    const planIds = new Map<string, string>()
    for (const p of PLANS) {
      const { app, ...rest } = p
      const values = { ...rest, applicationId: app ? appIds.get(app)! : null }
      await tx.insert(plans).values(values).onConflictDoNothing({ target: plans.code })
      const [row] = await tx.select({ id: plans.id }).from(plans).where(eq(plans.code, p.code))
      planIds.set(p.code, row!.id)
    }
    for (const [bundle, items] of Object.entries(BUNDLE_ITEMS)) {
      for (const item of items) {
        await tx.insert(bundleItems).values({ bundlePlanId: planIds.get(bundle)!, planId: planIds.get(item)! })
          .onConflictDoNothing()
      }
    }
    for (const a of ADDONS) {
      const { app, ...rest } = a
      const values = { ...rest, applicationId: appIds.get(app)! }
      await tx.insert(addons).values(values).onConflictDoNothing({ target: addons.code })
    }
    for (const [key, value] of Object.entries(DEFAULT_SETTINGS)) {
      await tx.insert(settings).values({ key, value }).onConflictDoNothing({ target: settings.key })
    }
  })
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const url = process.env.DATABASE_URL
  if (!url) throw new Error('DATABASE_URL is required')
  const { db, pool } = createDb(url)
  try {
    await seed(db)
    console.log('seed complete')
  } finally {
    await pool.end()
  }
}
