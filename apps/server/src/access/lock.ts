import type { Transaction } from '../common/audit.service.js'
export async function lockAccess(tx:Transaction) {
  await tx.query(tx.raw.sql`SELECT 1 AS locked FROM pg_advisory_xact_lock(81012,3)`.returnsRow({locked:'pg/int4@1'}).build())
}
