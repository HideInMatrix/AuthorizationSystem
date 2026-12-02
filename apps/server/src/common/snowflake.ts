import { setTimeout as sleep } from 'node:timers/promises'
import type { Database } from '../prisma/database.js'

export const SNOWFLAKE_EPOCH = Date.UTC(2026, 0, 1)
const MAX_TIME = (1n << 41n) - 1n
const MAX_SEQUENCE = 4095n

export class SnowflakeClockError extends Error {
  constructor() { super('Snowflake clock moved backwards or is outside the supported range') }
}

export function validateWorker(worker: number): void {
  if (!Number.isInteger(worker) || worker < 0 || worker > 1023) throw new RangeError('Invalid Snowflake worker')
}

/** Pure allocation calculation. Null means this millisecond is exhausted. */
export function nextCursor(last: bigint, now: number): bigint | null {
  if (!Number.isSafeInteger(now)) throw new SnowflakeClockError()
  const elapsed = BigInt(now) - BigInt(SNOWFLAKE_EPOCH)
  if (elapsed < 0n || elapsed > MAX_TIME || last < -1n || last > ((MAX_TIME << 12n) | MAX_SEQUENCE)) throw new SnowflakeClockError()
  const base = elapsed << 12n
  if (last >= 0n && (last >> 12n) > elapsed) throw new SnowflakeClockError()
  if (last < base) return base
  return (last & MAX_SEQUENCE) === MAX_SEQUENCE ? null : last + 1n
}

export function encodeSnowflake(worker: number, cursor: bigint): bigint {
  validateWorker(worker)
  if (cursor < 0n || cursor > ((MAX_TIME << 12n) | MAX_SEQUENCE)) throw new RangeError('Invalid Snowflake cursor')
  const id = ((cursor >> 12n) << 22n) | (BigInt(worker) << 12n) | (cursor & MAX_SEQUENCE)
  if (id === 0n) throw new RangeError('Zero is not a valid ID')
  return id
}

/** Every allocated ID is committed before delivery, independently of business transactions.
 * All processes sharing a worker serialize through the same persistent PostgreSQL row.
 */
export class SnowflakeGenerator {
  constructor(private readonly db: Database, private readonly worker: number, private readonly clock = Date.now) {
    validateWorker(worker)
  }

  async next(): Promise<bigint> {
    for (let attempt = 0; attempt < 100; attempt++) {
      const id = await this.db.transaction(async tx => {
        await tx.execute(tx.raw.sql`
          INSERT INTO public.snowflake_state (worker, last_value)
          VALUES (${this.worker}, -1)
          ON CONFLICT (worker) DO NOTHING
        `.affectedCount().build())
        const row = await tx.orm.public.SnowflakeState.where({ worker: this.worker }).forUpdate().first()
        if (!row) throw new Error('Snowflake allocation row is missing')
        let cursor = nextCursor(row.lastValue, this.clock())
        if (cursor === null) return null
        // Reserve the all-zero bit pattern rather than ever returning it.
        if (cursor === 0n && this.worker === 0) cursor = 1n
        await tx.orm.public.SnowflakeState.where({ worker: this.worker }).update({ lastValue: cursor })
        return encodeSnowflake(this.worker, cursor)
      })
      if (id !== null) return id
      await sleep(1)
    }
    throw new Error('Snowflake sequence exhausted; retry later')
  }
}
