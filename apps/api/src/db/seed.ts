import { fileURLToPath } from 'node:url'
import path from 'node:path'
import { createDb, type Db } from './client'
import { addons, applications, bundleItems, plans, settings } from './schema'
import { ADDONS, APPLICATIONS, BUNDLE_ITEMS, DEFAULT_SETTINGS, PLANS } from './catalog'

/** Idempotent: upserts catalog by natural key. Settings are inserted only if missing. */
export async function seed(db: Db): Promise<void> {
  await db.transaction(async (tx) => {
    const appIds = new Map<string, string>()
    for (const a of APPLICATIONS) {
      const [row] = await tx.insert(applications).values(a)
        .onConflictDoUpdate({ target: applications.key, set: { name: a.name, description: a.description } })
        .returning({ id: applications.id })
      appIds.set(a.key, row!.id)
    }
    const planIds = new Map<string, string>()
    for (const p of PLANS) {
      const { app, ...rest } = p
      const values = { ...rest, applicationId: app ? appIds.get(app)! : null }
      const [row] = await tx.insert(plans).values(values)
        .onConflictDoUpdate({ target: plans.code, set: values })
        .returning({ id: plans.id })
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
      await tx.insert(addons).values(values).onConflictDoUpdate({ target: addons.code, set: values })
    }
    for (const [key, value] of Object.entries(DEFAULT_SETTINGS)) {
      await tx.insert(settings).values({ key, value }).onConflictDoNothing()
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
