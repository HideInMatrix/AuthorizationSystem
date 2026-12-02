import {execFile} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {promisify} from 'node:util'
import {createClient} from 'redis'
import type {DatabaseService} from './prisma/database.module.js'

const serverRoot=fileURLToPath(new URL('../',import.meta.url))
const cli=fileURLToPath(new URL('../node_modules/prisma/dist/prisma.js',import.meta.url))
const execute=promisify(execFile)

/** Fail closed: an unrelated, partial, or older schema is never treated as empty. */
export async function emptyDatabase(db:DatabaseService){
  return db.client.transaction(async tx=>{
    const rows=await tx.query(tx.raw.sql`
      SELECT CASE WHEN
        EXISTS (SELECT 1 FROM pg_namespace WHERE nspname='public')
        AND NOT EXISTS (SELECT 1 FROM pg_namespace WHERE nspname NOT IN ('public','information_schema') AND left(nspname,3)<>'pg_')
        AND NOT EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public')
        AND NOT EXISTS (SELECT 1 FROM pg_type t JOIN pg_namespace n ON n.oid=t.typnamespace WHERE n.nspname='public')
        AND NOT EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public')
      THEN 1 ELSE 0 END AS empty
    `.returnsRow({empty:'pg/int4@1'}).build())
    return rows[0]?.empty===1
  })
}

/** Serialize first-install DDL across application processes without touching business locks. */
export async function withInstallationLock<T>(db:DatabaseService,action:()=>Promise<T>){
  return db.client.transaction(async tx=>{
    const rows=await tx.query(tx.raw.sql`SELECT CASE WHEN pg_try_advisory_xact_lock(81012,5) THEN 1 ELSE 0 END AS acquired`.returnsRow({acquired:'pg/int4@1'}).build())
    if(rows[0]?.acquired!==1)throw new Error('DATABASE_INSTALL_BUSY')
    return action()
  })
}

/** Use the shipped Prisma 8 CLI and authored migration graph, never db push/reset. */
export async function prismaInstallation(command:'migrate'|'verify',signal?:AbortSignal){
  try{
    await execute(process.execPath,[cli,'db',command,...(command==='migrate'?['--no-advance-ref']:[]),'--no-interactive'],{
      cwd:serverRoot,env:{...process.env},signal,timeout:180000,maxBuffer:4*1024*1024,
    })
  }catch{
    // CLI errors may include connection information; do not expose raw output to HTTP/logs.
    throw new Error('DATABASE_'+command.toUpperCase()+'_FAILED')
  }
}

export async function checkInstallationRedis(){
  const url=process.env.REDIS_URL
  if(!url)throw new Error('REDIS_URL is required')
  const redis=createClient({url,socket:{connectTimeout:3000,reconnectStrategy:false}})
  redis.on('error',()=>{})
  try{
    await redis.connect()
    if(await redis.ping()!=='PONG')throw new Error('Redis unavailable')
  }finally{if(redis.isOpen)redis.destroy()}
}
