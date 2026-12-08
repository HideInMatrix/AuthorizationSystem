import { setTimeout as sleep } from 'node:timers/promises'
import type { Database } from '#src/prisma/database'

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

/** Batch only requests already waiting in this process. Each reserved range
 * is committed in PostgreSQL before delivery; never cache speculative IDs.
 * Other processes sharing a worker still serialize on the persistent row. */
type Pending={resolve:(id:bigint)=>void;reject:(error:unknown)=>void}
export class SnowflakeGenerator {
  private pending:Pending[]=[]
  private running=false
  constructor(private readonly db: Database, private readonly worker: number, private readonly clock = Date.now) {
    validateWorker(worker)
  }

  next(): Promise<bigint> {
    return new Promise((resolve,reject)=>{
      this.pending.push({resolve,reject})
      if(!this.running){
        this.running=true
        queueMicrotask(()=>void this.drain())
      }
    })
  }

  private async reserve(count:number):Promise<bigint[]>{
    for(let attempt=0;attempt<100;attempt++){
      const ids=await this.db.transaction(async tx=>{
        await tx.execute(tx.raw.sql`
          INSERT INTO public.snowflake_state(worker,last_value)
          VALUES (${this.worker},-1) ON CONFLICT(worker) DO NOTHING
        `.affectedCount().build())
        const row=await tx.orm.public.SnowflakeState.where({worker:this.worker}).forUpdate().first()
        if(!row)throw new Error('Snowflake allocation row is missing')
        let first=nextCursor(row.lastValue,this.clock())
        if(first===null)return []
        if(first===0n&&this.worker===0)first=1n
        const length=Math.min(count,Number(MAX_SEQUENCE-(first&MAX_SEQUENCE)+1n))
        const last=first+BigInt(length-1)
        await tx.orm.public.SnowflakeState.where({worker:this.worker}).update({lastValue:last})
        return Array.from({length},(_,i)=>encodeSnowflake(this.worker,first+BigInt(i)))
      })
      if(ids.length)return ids
      await sleep(1)
    }
    throw new Error('Snowflake sequence exhausted; retry later')
  }
  private async drain(){
    try{
      while(this.pending.length){
        const batch=this.pending.splice(0,256)
        try{
          const ids=await this.reserve(batch.length)
          ids.forEach((id,i)=>batch[i].resolve(id))
          if(ids.length<batch.length)this.pending.unshift(...batch.slice(ids.length))
        }catch(error){
          for(const waiter of batch)waiter.reject(error)
        }
      }
    }finally{
      this.running=false
    }
  }
}
