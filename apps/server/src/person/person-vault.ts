import {createCipheriv,createDecipheriv,createHash,randomBytes} from 'node:crypto'
import type {Transaction} from '../common/audit.service.js'
import type {DatabaseService} from '../prisma/database.module.js'

type Profile={name:string|null;mobile:string|null;idCard:string|null;extraFields:Record<string,unknown>}
type Stored= {id:bigint;name:string|null;mobile:string|null;idCard:string|null;extraFields:unknown}
const prefix='person-v1'
function object(value:unknown):Record<string,unknown>{
  if(!value||typeof value!=='object'||Array.isArray(value))throw new Error('PERSON_DATA_INVALID')
  return value as Record<string,unknown>
}
function profile(row:Stored):Profile{
  return {name:row.name,mobile:row.mobile,idCard:row.idCard,extraFields:object(row.extraFields)}
}
function keyId(key:Buffer){return createHash('sha256').update(key).digest('hex').slice(0,32)}
export class PersonVault{
  private readonly keys=new Map<string,Buffer>()
  private readonly current:Buffer
  readonly activeId:string
  constructor(active=process.env.PERSON_DATA_KEY,previous=process.env.PERSON_DATA_PREVIOUS_KEYS??''){
    if(!active||!(/^[0-9a-f]{64}$/i.test(active)))throw new Error('PERSON_DATA_KEY required (32-byte hex)')
    this.current=Buffer.from(active,'hex');this.activeId=keyId(this.current)
    for(const raw of [active,...previous.split(',').filter(Boolean)]){
      if(!/^[0-9a-f]{64}$/i.test(raw))throw new Error('Invalid person data key')
      const key=Buffer.from(raw,'hex');this.keys.set(keyId(key),key)
    }
  }
  seal(id:bigint,plain:Profile){
    const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',this.current,iv)
    cipher.setAAD(Buffer.from(prefix+':'+id+':'+this.activeId))
    const data=Buffer.concat([cipher.update(JSON.stringify(plain),'utf8'),cipher.final()])
    return {name:null,mobile:null,idCard:null,extraFields:{_encrypted:[prefix,this.activeId,iv.toString('base64url'),cipher.getAuthTag().toString('base64url'),data.toString('base64url')].join('.')}}
  }
  open(row:Stored):Profile{
    const envelope=object(row.extraFields)._encrypted
    if(typeof envelope!=='string'||row.name!==null||row.mobile!==null||row.idCard!==null||Object.keys(object(row.extraFields)).length!==1)throw new Error('PERSON_DATA_NOT_ENCRYPTED')
    const parts=envelope.split('.')
    if(parts.length!==5||parts[0]!==prefix)throw new Error('PERSON_DATA_INVALID')
    const [,id,iv,tag,data]=parts,key=this.keys.get(id)
    if(!key)throw new Error('PERSON_DATA_KEY_MISMATCH')
    try{
      const nonce=Buffer.from(iv,'base64url'),authTag=Buffer.from(tag,'base64url')
      if(nonce.length!==12||authTag.length!==16)throw new Error()
      const decipher=createDecipheriv('aes-256-gcm',key,nonce)
      decipher.setAAD(Buffer.from(prefix+':'+row.id+':'+id));decipher.setAuthTag(authTag)
      const decoded=JSON.parse(Buffer.concat([decipher.update(Buffer.from(data,'base64url')),decipher.final()]).toString())
      const p=object(decoded)
      if(['name','mobile','idCard'].some(k=>p[k]!==null&&typeof p[k]!=='string'))throw new Error()
      return {name:p.name as string|null,mobile:p.mobile as string|null,idCard:p.idCard as string|null,extraFields:object(p.extraFields)}
    }catch{throw new Error('PERSON_DATA_INVALID')}
  }
  /** Explicit migration only; never interpret malformed encrypted payloads as plaintext. */
  convert(row:Stored){
    const extras=object(row.extraFields)
    if(Object.hasOwn(extras,'_encrypted')){
      const plain=this.open(row)
      return (extras._encrypted as string).startsWith(prefix+'.'+this.activeId+'.')?null:this.seal(row.id,plain)
    }
    return this.seal(row.id,profile(row))
  }
}
export async function encryptProfiles(db:DatabaseService,vault=new PersonVault()){
  return db.client.transaction(async (tx:Transaction)=>{
    await tx.query(tx.raw.sql`SELECT 1 AS locked FROM pg_advisory_xact_lock(81012,2)`.returnsRow({locked:'pg/int4@1'}).build())
    let changed=0
    const rows=await tx.orm.public.Person.all()
    for(const row of rows){
      const next=vault.convert(row)
      if(next){await tx.orm.public.Person.where({id:row.id}).update(next);changed++}
    }
    return changed
  })
}
