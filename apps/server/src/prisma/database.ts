import postgres from '@prisma/orm-postgres/runtime'
import { contractFromJson } from '@prisma/orm-postgres/static'
import type { Contract } from '#src/prisma/contract.d'
import contractJson from './contract.json' with { type: 'json' }

const contract = contractFromJson<Contract>(contractJson)

/** One client per application lifecycle; callers close it on shutdown. */
export function createDatabase(url: string) {
  if (!url) throw new Error('DATABASE_URL is required')
  return postgres({ contract, url })
}

export type Database = ReturnType<typeof createDatabase>
