import {createCipheriv,createDecipheriv,createHash,randomBytes} from 'node:crypto'
import type {Transaction} from '#src/common/audit.service'
import type {DatabaseService} from '#src/prisma/database.module'
import {BASE_FIELDS,isBase,PersonError,type BaseField,type FieldValue} from '#src/person/person-fields'

export type Values=Record<string,FieldValue>
export type StoredBase={id:bigint;name:string|null;mobile:string|null;idCard:string|null;email:string|null}
export type StoredExtra={personId:bigint;fieldId:bigint;cipher:string}
export type StoredPerson=StoredBase&{version:bigint;status:string;createdAt:Date;updatedAt:Date}
type FieldIdentity={id:bigint|string;code:string}
const prefix='person-field-v1'
const baseContext=(code:BaseField)=>'base:'+code
const extraContext=(fieldId:bigint)=>'extra:'+fieldId
const keyId=(key:Buffer)=>createHash('sha256').update(key).digest('hex').slice(0,32)
function validValue(v:unknown):v is Exclude<FieldValue,null>{
  return typeof v==='string'||typeof v==='boolean'||typeof v==='number'&&Number.isFinite(v)||Array.isArray(v)&&v.every(x=>typeof x==='string')
}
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
  private seal(id:bigint,context:string,value:Exclude<FieldValue,null>){
    if(!validValue(value))throw new Error('PERSON_DATA_INVALID')
    const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',this.current,iv)
    cipher.setAAD(Buffer.from(prefix+':'+id+':'+context+':'+this.activeId))
    const data=Buffer.concat([cipher.update(JSON.stringify(value),'utf8'),cipher.final()])
    return [prefix,this.activeId,iv.toString('base64url'),cipher.getAuthTag().toString('base64url'),data.toString('base64url')].join('.')
  }
  private open(id:bigint,context:string,envelope:string):Exclude<FieldValue,null>{
    const parts=envelope.split('.')
    if(parts.length!==5||parts[0]!==prefix)throw new Error('PERSON_DATA_NOT_ENCRYPTED')
    const [,keyId,iv,tag,data]=parts,key=this.keys.get(keyId)
    if(!key)throw new Error('PERSON_DATA_KEY_MISMATCH')
    try{
      const nonce=Buffer.from(iv,'base64url'),authTag=Buffer.from(tag,'base64url')
      if(nonce.length!==12||authTag.length!==16)throw new Error()
      const decipher=createDecipheriv('aes-256-gcm',key,nonce)
      decipher.setAAD(Buffer.from(prefix+':'+id+':'+context+':'+keyId));decipher.setAuthTag(authTag)
      const value=JSON.parse(Buffer.concat([decipher.update(Buffer.from(data,'base64url')),decipher.final()]).toString())
      if(!validValue(value))throw new Error()
      return value
    }catch{throw new Error('PERSON_DATA_INVALID')}
  }
  sealBase(id:bigint,values:Values):Partial<Record<BaseField,string|null>>{
    const patch:Partial<Record<BaseField,string|null>>={}
    for(const code of BASE_FIELDS)if(Object.hasOwn(values,code)){
      const value=values[code]
      if(value!==null&&typeof value!=='string')throw new Error('PERSON_DATA_INVALID')
      patch[code]=value===null?null:this.seal(id,baseContext(code),value)
    }
    return patch
  }
  openBase(row:StoredBase,code:BaseField):string|null{
    const cipher=row[code]
    if(cipher===null)return null
    const value=this.open(row.id,baseContext(code),cipher)
    if(typeof value!=='string')throw new Error('PERSON_DATA_INVALID')
    return value
  }
  sealExtra(id:bigint,fieldId:bigint,value:Exclude<FieldValue,null>){return this.seal(id,extraContext(fieldId),value)}
  openExtra(row:StoredExtra){return this.open(row.personId,extraContext(row.fieldId),row.cipher)}
  isCurrent(cipher:string){return cipher.startsWith(prefix+'.'+this.activeId+'.')}
}

/** Authentication reads just the relevant fixed column, not extension values. */
export function readProfileField(row:StoredBase,code:BaseField){return new PersonVault().openBase(row,code)}

export function decodeProfile(row:StoredBase,extras:readonly StoredExtra[],rules:readonly FieldIdentity[],vault:PersonVault,readable?:ReadonlySet<string>):Values{
  const values:Values=Object.create(null),codes=new Map(rules.map(f=>[String(f.id),f.code]))
  for(const code of BASE_FIELDS)if(!readable||readable.has(code))values[code]=vault.openBase(row,code)
  for(const extra of extras){
    const code=codes.get(String(extra.fieldId))
    if(extra.personId!==row.id||!code||isBase(code))throw new Error('PERSON_DATA_INVALID')
    if(!readable||readable.has(code))values[code]=vault.openExtra(extra)
  }
  return values
}
export function projectProfile(values:Values){
  const base=(code:BaseField)=>typeof values[code]==='string'?values[code] as string:null
  return {name:base('name'),mobile:base('mobile'),idCard:base('idCard'),email:base('email'),extraFields:Object.fromEntries(Object.entries(values).filter(([code])=>!isBase(code)&&values[code]!==null))}
}

/** One SQL statement gives a coherent MVCC snapshot of base and extension
 * rows. Limit the person page first; no per-person queries or read row locks. */
export async function readStoredProfiles(tx:Transaction,page:number,pageSize:number,ids:readonly bigint[]|null=null){
  const selected=JSON.stringify(ids?.map(String)??[])
  // Single-person lookups must use a direct primary-key predicate. A
  // generic IN(jsonb_array_elements_text(...)) + ORDER BY/LIMIT can select a
  // merge join and scan every earlier person index entry.
  const rows=ids?.length===1
    ?await tx.query(tx.raw.sql`
    SELECT jsonb_build_object('id',p.id::text,'name',p.name,'mobile',p.mobile,'idCard',p.id_card,'email',p.email,
      'version',p.version::text,'status',p.status,'createdAt',p.created_at,'updatedAt',p.updated_at,
      'extras',COALESCE(v.extras,'[]'::jsonb))::text AS data
    FROM public.person p
    LEFT JOIN LATERAL (SELECT jsonb_agg(jsonb_build_object('fieldId',field_id::text,'cipher',cipher)) AS extras
                       FROM public.person_field_value WHERE person_id=p.id) v ON true
    WHERE p.id=${ids[0]}
    LIMIT ${pageSize} OFFSET ${(page-1)*pageSize}
  `.returnsRow({data:'pg/text@1'}).build())
    :await tx.query(tx.raw.sql`
    SELECT jsonb_build_object('id',p.id::text,'name',p.name,'mobile',p.mobile,'idCard',p.id_card,'email',p.email,
      'version',p.version::text,'status',p.status,'createdAt',p.created_at,'updatedAt',p.updated_at,
      'extras',COALESCE(v.extras,'[]'::jsonb))::text AS data
    FROM (SELECT id,name,mobile,id_card,email,version,status,created_at,updated_at FROM public.person
          WHERE (${ids===null} OR id IN (SELECT value::bigint FROM jsonb_array_elements_text(${selected}::jsonb)))
          ORDER BY id LIMIT ${pageSize} OFFSET ${(page-1)*pageSize}) p
    LEFT JOIN LATERAL (SELECT jsonb_agg(jsonb_build_object('fieldId',field_id::text,'cipher',cipher)) AS extras
                       FROM public.person_field_value WHERE person_id=p.id) v ON true
    ORDER BY p.id
  `.returnsRow({data:'pg/text@1'}).build())
  return rows.map(({data})=>{
    const value=JSON.parse(data) as Omit<StoredPerson,'id'|'version'|'createdAt'|'updatedAt'>&{id:string;version:string;createdAt:string;updatedAt:string;extras:{fieldId:string;cipher:string}[]}
    const {extras,...p}=value
    const row:StoredPerson={...p,id:BigInt(p.id),version:BigInt(p.version),createdAt:new Date(p.createdAt),updatedAt:new Date(p.updatedAt)}
    return {row,extras:extras.map(e=>({personId:row.id,fieldId:BigInt(e.fieldId),cipher:e.cipher}))}
  })
}

/** Caller owns the person row and holds stable field rules. Update only
 * submitted extension values; absent keys leave all other rows untouched. */
export async function writeExtras(tx:Transaction,vault:PersonVault,id:bigint,values:Values,rules:readonly FieldIdentity[]){
  const fields=new Map(rules.map(f=>[f.code,BigInt(f.id)]))
  const upserts:{field_id:string;cipher:string}[]=[],deletes:string[]=[]
  for(const [code,value] of Object.entries(values)){
    if(isBase(code))continue
    const fieldId=fields.get(code)
    if(!fieldId)throw new PersonError('FIELD_NOT_AVAILABLE',code)
    if(value===null)deletes.push(String(fieldId))
    else upserts.push({field_id:String(fieldId),cipher:vault.sealExtra(id,fieldId,value)})
  }
  if(deletes.length)await tx.execute(tx.raw.sql`DELETE FROM public.person_field_value WHERE person_id=${id} AND field_id IN (SELECT value::bigint FROM jsonb_array_elements_text(${JSON.stringify(deletes)}::jsonb))`.affectedCount().build())
  if(upserts.length)await tx.execute(tx.raw.sql`INSERT INTO public.person_field_value(person_id,field_id,cipher)
    SELECT ${id},r.field_id::bigint,r.cipher FROM jsonb_to_recordset(${JSON.stringify(upserts)}::jsonb) AS r(field_id text,cipher text)
    ON CONFLICT(person_id,field_id) DO UPDATE SET cipher=excluded.cipher`.affectedCount().build())
}

/** Only current-format key rotation, never legacy profile conversion. */
export async function encryptProfiles(db:DatabaseService,vault=new PersonVault()){
  return db.client.transaction(async tx=>{
    await tx.query(tx.raw.sql`SELECT 1 AS locked FROM pg_advisory_xact_lock(81012,2)`.returnsRow({locked:'pg/int4@1'}).build())
    const rules=await tx.orm.public.PersonField.all()
    const allowed=new Set(rules.filter(f=>!isBase(f.code)).map(f=>f.id))
    let cursor=0n,changed=0
    while(true){
      const rows=await tx.orm.public.Person.where(r=>r.id.gt(cursor)).orderBy(r=>r.id.asc()).limit(200).all()
      if(!rows.length)break
      for(const row of rows){
        const patch:Values={}
        for(const code of BASE_FIELDS){
          const value=vault.openBase(row,code)
          if(row[code]!==null&&!vault.isCurrent(row[code]!))patch[code]=value
        }
        if(Object.keys(patch).length){await tx.orm.public.Person.where({id:row.id}).update(vault.sealBase(row.id,patch));changed++}
      }
      cursor=rows[rows.length-1].id
    }
    // Paginate by composite key; rotate values without updating person revisions.
    let personId=0n,fieldId=0n
    while(true){
      const rows=await tx.query(tx.raw.sql`SELECT person_id::text AS person_id,field_id::text AS field_id,cipher FROM public.person_field_value WHERE (person_id,field_id)>(${personId},${fieldId}) ORDER BY person_id,field_id LIMIT 500`.returnsRow({person_id:'pg/text@1',field_id:'pg/text@1',cipher:'pg/text@1'}).build())
      if(!rows.length)break
      for(const r of rows){
        personId=BigInt(r.person_id);fieldId=BigInt(r.field_id)
        if(!allowed.has(fieldId))throw new Error('PERSON_DATA_INVALID')
        const value=vault.openExtra({personId,fieldId,cipher:r.cipher})
        if(!vault.isCurrent(r.cipher)){await tx.orm.public.PersonFieldValue.where({personId,fieldId}).update({cipher:vault.sealExtra(personId,fieldId,value)});changed++}
      }
    }
    return changed
  })
}
