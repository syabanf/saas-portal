import type { Db } from '../db/client'
import { auditLogs } from '../db/schema'

export interface AuditEntry {
  action: string
  actorUserId?: string | null
  organizationId?: string | null
  targetType?: string
  targetId?: string
  metadata?: Record<string, unknown>
  ip?: string | null
}

type Tx = Pick<Db, 'insert'>
export async function audit(db: Tx, e: AuditEntry) {
  await db.insert(auditLogs).values({ ...e, metadata: e.metadata ?? {} })
}
