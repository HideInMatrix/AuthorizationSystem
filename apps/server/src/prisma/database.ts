import postgres from '@prisma/orm-postgres/runtime'
import { contractFromJson } from '@prisma/orm-postgres/static'
import type { Contract } from '#src/prisma/contract.d'
import contractJson from './contract.json' with { type: 'json' }

const contract = contractFromJson<Contract>(contractJson)

/** One client per application lifecycle; callers close it on shutdown. */
export function createDatabase(url: string) {
  if (!url) throw new Error('DATABASE_URL is required')
  const raw=process.env.DATABASE_POOL_MAX??'10'
  if(!/^[1-9][0-9]{0,2}$/.test(raw)||Number(raw)>100)throw new Error('DATABASE_POOL_MAX must be an integer from 1 to 100')
  return postgres({ contract, url, poolOptions:{max:Number(raw)} })
}

export type Database = ReturnType<typeof createDatabase>
