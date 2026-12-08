import {createHash} from 'node:crypto'
import {assertRevision,fieldRevision,formRevision,grantRevision as grantRevisionForRegistration,nextRevisionDate,readFieldSnapshot,profileRevision,lockSharedFields} from '#src/person/field-transaction'
import {normalizeEmail,normalizePhone,normalizeMobileLogin} from '#src/account/email'
import {isInitialPassword} from '#src/account/password'
import {authenticationRegistry} from '#src/authentication/registry'
import { Injectable,type OnModuleInit } from '@nestjs/common'
import { DatabaseService } from '#src/prisma/database.module'
import { AuditService, type Transaction } from '#src/common/audit.service'
import { SnowflakeService } from '#src/common/snowflake.service'
import { OperationSource } from '#src/common/operation-source'
import { serializeId } from '#src/common/id'
import { BASE_FIELDS, BASE_FIELD_NAMES, isBase, normalize, validateRule, registrationFieldPlan, UniqueKeys, PersonError, type FieldRule, type FieldValue, type FieldOption, type FieldType } from '#src/person/person-fields'

import {rotateUniqueIndex} from '#src/person/unique-rotation'
import {lockAccess} from '#src/access/lock'
import {CENTER_APP_ID} from '#src/access/center-application'
import { PersonVault,encryptProfiles,decodeProfile,projectProfile,readStoredProfiles,writeExtras,type StoredPerson } from '#src/person/person-vault'

type Values = Record<string,FieldValue>
type PersonRow = StoredPerson
type FieldInput = {code:string;name:string;type:FieldType;required?:boolean;uniqueEnabled?:boolean;enabled?:boolean;options?:FieldOption[]|null;sort?:number}
type FieldPatch = Partial<Omit<FieldInput,'code'|'type'>>
type LockedRule=FieldRule&{createdAt:Date;updatedAt:Date}
type MutationGuard=(tx:Transaction,rules:readonly LockedRule[])=>Promise<unknown>

// Rule mutations and unique/login writes are exclusive. Ordinary profile
// patches share the rule/access locks and serialize only on their person row.
async function lockRules(tx: Transaction,shared=false) {
  if(shared){await tx.query(tx.raw.sql`SELECT 1 AS locked FROM pg_advisory_xact_lock_shared(81012,2)`.returnsRow({locked:'pg/int4@1'}).build());return}
  await tx.query(tx.raw.sql`SELECT 1 AS locked FROM pg_advisory_xact_lock(81012, 2)`.returnsRow({locked:'pg/int4@1'}).build())
}
function object(value:unknown): Record<string,unknown> {
  if (!value || typeof value!=='object' || Array.isArray(value) || ![Object.prototype,null].includes(Object.getPrototypeOf(value))) throw new PersonError('INVALID_REQUEST')
  return value as Record<string,unknown>
}
async function readValues(tx:Transaction,row:PersonRow,vault:PersonVault,rules:readonly FieldRule[]):Promise<Values> {
  return decodeProfile(row,await tx.orm.public.PersonFieldValue.where({personId:row.id}).all(),rules,vault)
}
function alternateMobile(value:FieldValue){
  const phone=normalizeMobileLogin(value)
  if(!phone||!/^\+861[3-9][0-9]{9}$/.test(phone))return null
  return value===phone?phone.slice(3):phone
}
function dto(row:PersonRow,values:Values) {
  return {personId:serializeId(row.id),revision:profileRevision(row),...projectProfile(values),status:row.status,createdAt:row.createdAt.toISOString(),updatedAt:row.updatedAt.toISOString()}
}
function ruleDto(rule:FieldRule & {createdAt:Date;updatedAt:Date}) { return {...rule,id:serializeId(rule.id),createdAt:rule.createdAt.toISOString(),updatedAt:rule.updatedAt.toISOString(),builtIn:isBase(rule.code)} }

@Injectable()
export class PersonService implements OnModuleInit {
  private readonly vault=new PersonVault()
  private readonly keys=new UniqueKeys(process.env.PERSON_UNIQUE_KEY)
  constructor(private readonly database:DatabaseService,private readonly ids:SnowflakeService,private readonly audit:AuditService) {}

  async onModuleInit(){
    await encryptProfiles(this.database,this.vault)
    await rotateUniqueIndex(this.database,this.vault,this.keys)

  }

  private async rules(tx:Transaction) {
    const rows=await tx.orm.public.PersonField.orderBy(f=>f.id.asc()).all()
    if (!BASE_FIELDS.every(code=>rows.some(r=>r.code===code))) throw new PersonError('FIELD_RULES_NOT_INITIALIZED')
    return rows
  }
  private async checkKey(tx:Transaction) {
    const prefix=this.keys.prefix+'%'
    const rows=await tx.query(tx.raw.sql`SELECT 1 AS invalid FROM public.person_unique_value WHERE value_key NOT LIKE ${prefix} LIMIT 1`.returnsRow({invalid:'pg/int4@1'}).build())
    if (rows.length) throw new PersonError('UNIQUE_KEY_MISMATCH')
  }
  private async prepare(tx:Transaction,shared=false) {
    await lockRules(tx,shared)
    await this.checkKey(tx)
    return this.rules(tx)
  }
  async initializeFields(source:OperationSource) {
    const ids=await Promise.all(BASE_FIELDS.map(()=>this.ids.next()))
    return this.audit.mutate(source,{action:'person.field.initialize',resourceType:'person_field'},async tx=>{
      await lockRules(tx)
      const existing=await tx.orm.public.PersonField.all()
      const names=BASE_FIELD_NAMES
      for (const [i,code] of BASE_FIELDS.entries()) {
        if(existing.some(r=>r.code===code)) continue
        const now=new Date()
        await tx.orm.public.PersonField.create({id:ids[i],code,name:names[i],type:'text',required:false,uniqueEnabled:code==='email',enabled:true,options:null,sort:i,createdAt:now,updatedAt:now})
      }
      return (await this.rules(tx)).map(ruleDto)
    })
  }
  async snapshot<T>(read:(tx:Transaction)=>Promise<T>){return readFieldSnapshot(this.database.client,read)}
  async listFields(tx?:Transaction) { return (await (tx??this.database.client).orm.public.PersonField.orderBy(f=>f.id.asc()).all()).map(ruleDto) }

  async createField(source:OperationSource,input:FieldInput,guard?:MutationGuard) {
    const id=await this.ids.next()
    const rule:FieldRule={id,code:input.code,name:input.name,type:input.type,required:input.required??false,uniqueEnabled:input.uniqueEnabled??false,enabled:input.enabled??true,options:input.options??null,sort:input.sort??0}
    validateRule(rule)
    if(isBase(rule.code)||rule.code==='phone') throw new PersonError('INVALID_FIELD_CODE')
    return this.audit.mutate(source,{action:'person.field.create',resourceType:'person_field',resourceId:id},async tx=>{
      await lockAccess(tx)
      const rules=await this.prepare(tx)
      await guard?.(tx,rules)
      if(await tx.orm.public.PersonField.where({code:rule.code}).first()) throw new PersonError('FIELD_CODE_EXISTS')
      if(rule.required && await tx.orm.public.Person.select('id').first()) throw new PersonError('FIELD_RULE_CONFLICT',rule.code)
      const now=new Date()
      await tx.orm.public.PersonField.create({...rule, options:rule.options as FieldOption[]|null,createdAt:now,updatedAt:now})
      return ruleDto((await tx.orm.public.PersonField.where({id}).first())!)
    })
  }
  async updateField(source:OperationSource,id:bigint,patch:FieldPatch,expectedUpdatedAt?:unknown,guard?:MutationGuard) {
    serializeId(id)
    return this.audit.mutate(source,{action:'person.field.update',resourceType:'person_field',resourceId:id},async tx=>{
      await lockAccess(tx)
      const rules=await this.prepare(tx)
      await guard?.(tx,rules)
      const old=rules.find(r=>r.id===id)
      if(!old) throw new PersonError('NOT_FOUND')
      assertRevision(expectedUpdatedAt,old.updatedAt.toISOString())
      for(const key of Object.keys(object(patch))) if(!['name','required','uniqueEnabled','enabled','options','sort'].includes(key)) throw new PersonError('INVALID_FIELD_RULE')
      const next={...old,...patch}
      validateRule(next)
      // Display-only edits and relaxed constraints never scan profiles.
      // Validate re-enabled/strengthened rules; rebuild only newly enabled
      // unique indexes in bounded SQL batches, with rollback on any conflict.
      const rebuildUnique=!old.uniqueEnabled&&next.uniqueEnabled
      const checkExisting=next.enabled&&(!old.enabled||!old.required&&next.required||rebuildUnique||JSON.stringify(old.options)!==JSON.stringify(next.options))
      if(old.uniqueEnabled&&!next.uniqueEnabled||rebuildUnique)await tx.execute(tx.raw.sql`DELETE FROM public.person_unique_value WHERE field_id = ${id}`.affectedCount().build())
      if(checkExisting){
        if(!isBase(next.code)&&next.required){
          const missing=await tx.query(tx.raw.sql`SELECT 1 AS missing FROM public.person p WHERE NOT EXISTS(SELECT 1 FROM public.person_field_value v WHERE v.person_id=p.id AND v.field_id=${id}) LIMIT 1`.returnsRow({missing:'pg/int4@1'}).build())
          if(missing.length)throw new PersonError('FIELD_RULE_CONFLICT',next.code)
        }
        let cursor=0n
        const keys=new Set<string>()
        while(true){
          // Base rules read the relevant fixed column; extension rules visit
          // only existing values for this field via (field_id,person_id).
          const code=next.code
          const rows=isBase(code)
            ?(await tx.orm.public.Person.where(r=>r.id.gt(cursor)).orderBy(r=>r.id.asc()).limit(200).all()).map(row=>({personId:row.id,value:this.vault.openBase(row,code)}))
            :(await tx.query(tx.raw.sql`SELECT person_id::text AS person_id,cipher FROM public.person_field_value WHERE field_id=${id} AND person_id>${cursor} ORDER BY person_id LIMIT 200`.returnsRow({person_id:'pg/text@1',cipher:'pg/text@1'}).build())).map(row=>({personId:BigInt(row.person_id),value:this.vault.openExtra({personId:BigInt(row.person_id),fieldId:id,cipher:row.cipher})}))
          if(!rows.length)break
          const registrations:{person_id:string;value_key:string}[]=[]
          for(const row of rows){
            let normalized:FieldValue
            try{normalized=normalize(next,row.value)}catch{throw new PersonError('FIELD_RULE_CONFLICT',next.code)}
            if(next.required&&normalized===null)throw new PersonError('FIELD_RULE_CONFLICT',next.code)
            if(rebuildUnique&&normalized!==null){
              const valueKey=this.keys.value(next,normalized),comparisonKey=next.code==='mobile'?(normalizeMobileLogin(normalized)??valueKey):valueKey
              if(keys.has(comparisonKey))throw new PersonError('FIELD_RULE_CONFLICT',next.code)
              keys.add(comparisonKey)
              registrations.push({person_id:String(row.personId),value_key:valueKey})
            }
          }
          if(registrations.length)await tx.execute(tx.raw.sql`INSERT INTO public.person_unique_value(field_id,person_id,value_key) SELECT ${id},r.person_id::bigint,r.value_key FROM jsonb_to_recordset(${JSON.stringify(registrations)}::jsonb) AS r(person_id text,value_key text)`.affectedCount().build())
          cursor=rows[rows.length-1].personId
        }
      }
      await tx.orm.public.PersonField.where({id}).update({name:next.name,required:next.required,uniqueEnabled:next.uniqueEnabled,enabled:next.enabled,options:next.options as FieldOption[]|null,sort:next.sort,updatedAt:nextRevisionDate(old.updatedAt)})
      return ruleDto((await tx.orm.public.PersonField.where({id}).first())!)
    })
  }
  async deleteField(source:OperationSource,id:bigint,confirmCode:unknown,expectedUpdatedAt?:unknown,guard?:MutationGuard){
    serializeId(id)
    return this.audit.mutate(source,{action:'person.field.delete',resourceType:'person_field',resourceId:id},async tx=>{
      await lockAccess(tx)
      const rules=await this.prepare(tx),field=rules.find(r=>r.id===id)
      await guard?.(tx,rules)
      if(!field)throw new PersonError('NOT_FOUND')
      if(isBase(field.code))throw new PersonError('BUILTIN_FIELD_PROTECTED')
      assertRevision(expectedUpdatedAt,field.updatedAt.toISOString())
      if(confirmCode!==field.code)throw new PersonError('FIELD_DELETE_CONFIRMATION')
      // Delete only indexed extension records; no profile decrypt/rewrite.
      // Definition revision invalidates old forms without touching person rows.
      const affectedPersons=await tx.execute(tx.raw.sql`DELETE FROM public.person_field_value WHERE field_id=${id}`.affectedCount().build())
      await tx.execute(tx.raw.sql`DELETE FROM public.application_field_grant WHERE field_id=${id}`.affectedCount().build())
      await tx.execute(tx.raw.sql`DELETE FROM public.person_unique_value WHERE field_id=${id}`.affectedCount().build())
      await tx.orm.public.PersonField.where({id}).delete()
      return {ok:true,affectedPersons:affectedPersons.affectedRows}
    })
  }
  /** The proof comes from a trusted platform adapter, never from profile input.
   * The profile is canonical; the LoginIdentity subject is ownership evidence.
   * Caller holds the access lock. Require field write permission for changes. */
  async syncVerifiedMobile(tx:Transaction,source:OperationSource,id:bigint,phone:string){
    if(normalizePhone(phone)!==phone)throw new PersonError('FIELD_VALIDATION_FAILED','mobile')
    return this.syncCredentialField(tx,source,id,'mobile',phone,true)
  }
  /** Administrative password provisioning uses the same email definition and
   * unique registry as person creation; it may fill an empty email, not
   * silently replace an existing address. */
  async syncCredentialEmail(tx:Transaction,source:OperationSource,id:bigint,email:string){
    return this.syncCredentialField(tx,source,id,'email',email,false)
  }
  private async syncCredentialField(tx:Transaction,source:OperationSource,id:bigint,code:'mobile'|'email',input:string,requireGrant:boolean){
    const rules=await this.prepare(tx),rule=rules.find(f=>f.code===code)!
    const value=normalize(rule,input)
    if(!rule.enabled||typeof value!=='string')throw new PersonError('FIELD_VALIDATION_FAILED',code)
    const row=await tx.orm.public.Person.where({id}).first()
    if(!row)throw new PersonError('NOT_FOUND')
    const old=this.vault.openBase(row,code)
    if(old===value)return false
    if(code==='email'&&old!=null)throw new PersonError('FIELD_VALIDATION_FAILED',code)
    if(requireGrant&&(!source.appId||!(await tx.orm.public.ApplicationFieldGrant.where({appId:source.appId,fieldId:rule.id}).first())?.canWrite))throw new PersonError('FIELD_NOT_AVAILABLE',code)
    if(rule.uniqueEnabled){
      const valueKey=this.keys.value(rule,value),alternate=code==='mobile'?alternateMobile(value):null
      for(const key of [valueKey,...(alternate?[this.keys.value(rule,alternate)]:[])]){const existing=await tx.orm.public.PersonUniqueValue.where({fieldId:rule.id,valueKey:key}).first();if(existing&&existing.personId!==id)throw new PersonError('PERSON_UNIQUE_CONFLICT')}
      await tx.execute(tx.raw.sql`DELETE FROM public.person_unique_value WHERE field_id=${rule.id} AND person_id=${id}`.affectedCount().build())
      await tx.orm.public.PersonUniqueValue.create({fieldId:rule.id,personId:id,valueKey})
    }
    await tx.orm.public.Person.where({id}).update({...this.vault.sealBase(id,{[code]:value}),version:row.version+1n,...source.updatedFields(nextRevisionDate(row.updatedAt))})
    return true
  }
  private inputValues(input:unknown,rules:FieldRule[]):Values {
    const inputObject=object(input)
    const values:Values=Object.create(null)
    const map=new Map(rules.map(r=>[r.code,r]))
    for(const [code,raw] of Object.entries(inputObject)) {
      if(code==='extraFields') {
        for(const [extra,value] of Object.entries(object(raw))) {
          const rule=map.get(extra)
          if((isBase(extra)&&extra!=='email')||!rule?.enabled||Object.hasOwn(values,extra)) throw new PersonError('FIELD_NOT_AVAILABLE',extra)
          values[extra]=normalize(rule,value)
        }
      } else {
        const rule=map.get(code)
        if(!isBase(code)||!rule?.enabled||Object.hasOwn(values,code)) throw new PersonError('FIELD_NOT_AVAILABLE',code)
        values[code]=normalize(rule,raw)
      }
    }
    return values
  }
  private required(values:Values,rules:FieldRule[]) {
    for(const rule of rules) if(rule.enabled&&rule.required&&(values[rule.code]??null)===null) throw new PersonError('FIELD_VALIDATION_FAILED',rule.code)
  }
  private entries(values:Values,rules:FieldRule[]) {
    return rules.filter(r=>r.enabled&&r.uniqueEnabled).flatMap(r=>{
      const value=normalize(r,values[r.code]??null)
      const alternate=r.code==='mobile'?alternateMobile(value):null
      return value===null?[]:[{fieldId:r.id,valueKey:this.keys.value(r,value),code:r.code,alternateKey:alternate?this.keys.value(r,alternate):null}]
    })
  }
  private lookupKeys(entries:ReturnType<PersonService['entries']>){
    return entries.flatMap(e=>[e.valueKey,...(e.alternateKey?[e.alternateKey]:[])].map(value_key=>({field_id:String(e.fieldId),value_key})))
  }
  private async matches(tx:Transaction,entries:ReturnType<PersonService['entries']>) {
    const keys=this.lookupKeys(entries)
    if(!keys.length)return new Set<bigint>()
    const rows=await tx.query(tx.raw.sql`
      SELECT DISTINCT v.person_id::text AS person_id
      FROM jsonb_to_recordset(${JSON.stringify(keys)}::jsonb) AS k(field_id text,value_key text)
      JOIN public.person_unique_value v ON v.field_id=k.field_id::bigint AND v.value_key=k.value_key
    `.returnsRow({person_id:'pg/text@1'}).build())
    return new Set(rows.map(r=>BigInt(r.person_id)))
  }
  private async insertUnique(tx:Transaction,id:bigint,entries:ReturnType<PersonService['entries']>){
    if(!entries.length)return
    const keys=entries.map(e=>({field_id:String(e.fieldId),value_key:e.valueKey}))
    await tx.execute(tx.raw.sql`INSERT INTO public.person_unique_value(field_id,person_id,value_key)
      SELECT k.field_id::bigint,${id},k.value_key FROM jsonb_to_recordset(${JSON.stringify(keys)}::jsonb) AS k(field_id text,value_key text)`.affectedCount().build())
  }
  /** Only create/match shares configuration locks. Unique/login mutations
   * and registration still take the exclusive access lock. All competing
   * create requests lock identical keys (including alternate mobile spellings)
   * in signed bigint order; collisions merely serialize unrelated requests. */
  private async lockCreateKeys(tx:Transaction,entries:ReturnType<PersonService['entries']>){
    if(!entries.length){await this.checkKey(tx);return}
    // Empty registry: serialize its first writer even if two instances have
    // accidentally configured different HMAC keys. Recheck after waiting.
    if(!await tx.orm.public.PersonUniqueValue.select('fieldId').first()){
      await tx.query(tx.raw.sql`SELECT 1 AS locked FROM pg_advisory_xact_lock(81012,5)`.returnsRow({locked:'pg/int4@1'}).build())
    }
    // Always check after the emptiness probe, including a concurrent first commit.
    await this.checkKey(tx)
    const keys=[...new Set(this.lookupKeys(entries).map(k=>createHash('sha256').update('authsys:create:'+k.field_id+':'+k.value_key).digest().readBigInt64BE()))].sort((a,b)=>a<b?-1:a>b?1:0)
    // Sequential acquisition makes the order explicit, including hash collisions.
    for(const key of keys)await tx.query(tx.raw.sql`SELECT 1 AS locked FROM pg_advisory_xact_lock(${key}::bigint)`.returnsRow({locked:'pg/int4@1'}).build())
  }
  /** Registration can create a new person in its caller's transaction, never
   * claim a person solely from a match on contact details. */
  async createForRegistration(tx:Transaction,source:OperationSource,id:bigint,input:unknown,credentials:{registrationMethod:string;passwordHash:string|null;verifiedMobile?:string|null;formRevision?:unknown}){
    if(!authenticationRegistry.channel(credentials.registrationMethod)?.registration)throw new PersonError('FIELD_NOT_AVAILABLE')
    const rules=await this.prepare(tx)
    if(!source.appId)throw new PersonError('FIELD_NOT_AVAILABLE')
    const grants=await tx.orm.public.ApplicationFieldGrant.where({appId:source.appId}).all()
    assertRevision(Object.hasOwn(object(input),'extraFields')?credentials.formRevision??null:credentials.formRevision,formRevision(fieldRevision(rules),grantRevisionForRegistration(grants)))
    const granted=new Set(grants.filter(g=>g.canWrite).map(g=>g.fieldId))
    const writable=new Set(rules.filter(r=>granted.has(r.id)).map(r=>r.code))
    const plan=registrationFieldPlan(rules,writable)
    const verified=credentials.verifiedMobile
    const submitted=verified&&writable.has('mobile')?{...object(input),mobile:verified}:input
    const values=this.inputValues(submitted,rules),entries=this.entries(values,rules)
    if(plan.missingWriteFields.length)throw new PersonError('FIELD_NOT_AVAILABLE',plan.missingWriteFields[0].code)
    for(const code of Object.keys(values))if(!writable.has(code))throw new PersonError('FIELD_NOT_AVAILABLE',code)
    this.required(values,plan.fields)
    if((await this.matches(tx,entries)).size)throw new PersonError('REGISTRATION_EXISTING_PERSON')
    const phone=credentials.verifiedMobile??null
    // Only a trusted adapter supplies verifiedMobile. A typed mobile may be
    // a password username, but never creates an ownership proof.
    const personalPassword=!!credentials.passwordHash&&!isInitialPassword(credentials.passwordHash)
    const candidates=plan.loginFields.map(f=>f.code==='email'?normalizeEmail(values.email):personalPassword?normalizeMobileLogin(values.mobile):null)
    const username=phone??candidates.find(Boolean)??null
    if(personalPassword&&!username)throw new PersonError('REGISTRATION_LOGIN_REQUIRED')
    if(username&&await tx.orm.public.Person.where({username}).first())throw new PersonError('PERSON_UNIQUE_CONFLICT')
    const mobileLogin=normalizePhone(username)
    if(mobileLogin&&await tx.orm.public.LoginIdentity.where({provider:'phone',namespace:'e164',subject:mobileLogin}).first())throw new PersonError('REGISTRATION_EXISTING_PERSON')
    const mobileRule=rules.find(r=>r.code==='mobile'&&r.enabled&&r.uniqueEnabled)
    if(mobileRule&&mobileLogin&&/^\+861[3-9][0-9]{9}$/.test(mobileLogin)){
      for(const spelling of [mobileLogin,mobileLogin.slice(3)])if(await tx.orm.public.PersonUniqueValue.where({fieldId:mobileRule.id,valueKey:this.keys.value(mobileRule,spelling)}).first())throw new PersonError('REGISTRATION_EXISTING_PERSON')
    }
    await tx.orm.public.Person.create({id,status:'active',username,creationMethod:'registration',registrationMethod:credentials.registrationMethod,passwordHash:credentials.passwordHash,...this.vault.sealBase(id,values),...source.createdFields(new Date())})
    await writeExtras(tx,this.vault,id,values,rules)
    await this.insertUnique(tx,id,entries)
    return username
  }
  async createOrMatch(source:OperationSource,input:unknown,guard?:MutationGuard,expectedFields?:unknown) {
    const id=await this.ids.next()
    return this.audit.mutate(source,{action:'person.create_or_match',resourceType:'person'},async tx=>{
      await lockSharedFields(tx,!!guard)
      const rules=await this.rules(tx)
      await guard?.(tx,rules)
      assertRevision(expectedFields,fieldRevision(rules))
      const values=this.inputValues(input,rules)
      const entries=this.entries(values,rules)
      await this.lockCreateKeys(tx,entries)
      const matches=await this.matches(tx,entries)
      if(matches.size>1) throw new PersonError('PERSON_MATCH_CONFLICT')
      if(matches.size===1) return {personId:serializeId([...matches][0]),result:'matched' as const}
      this.required(values,rules)
      const username=typeof values.email==='string'?values.email:null
      if(username&&await tx.orm.public.Person.where({username}).first())throw new PersonError('PERSON_UNIQUE_CONFLICT')
      await tx.orm.public.Person.create({id,status:'active',username,passwordHash:null,creationMethod:source.appId?'application':source.accountId?'administrator':'system',...this.vault.sealBase(id,values),...source.createdFields(new Date())})
      await writeExtras(tx,this.vault,id,values,rules)
      await this.insertUnique(tx,id,entries)
      return {personId:serializeId(id),result:'created' as const}
    },result=>BigInt(result.personId))
  }
  async update(source:OperationSource,id:bigint,input:unknown,revoke?:(tx:Transaction)=>Promise<unknown>,guard?:MutationGuard,expectedRevision?:unknown,expectedFields?:unknown):Promise<ReturnType<typeof dto>>
  async update<T>(source:OperationSource,id:bigint,input:unknown,revoke:((tx:Transaction)=>Promise<unknown>)|undefined,guard:MutationGuard|undefined,expectedRevision:unknown,expectedFields:unknown,project:(row:ReturnType<typeof dto>,tx:Transaction)=>Promise<T>):Promise<T>
  async update(source:OperationSource,id:bigint,input:unknown,revoke?:(tx:Transaction)=>Promise<unknown>,guard?:MutationGuard,expectedRevision?:unknown,expectedFields?:unknown,project?:(row:ReturnType<typeof dto>,tx:Transaction)=>Promise<unknown>) {
    serializeId(id)
    // The preflight is only a lock-selection hint, never authorization.
    // If rules change before the shared locks are acquired, reject and reload;
    // never upgrade a held shared advisory lock to exclusive.
    const db=this.database.client
    const hint=await db.query(db.raw.sql`SELECT id::text AS id,code,enabled,unique_enabled,updated_at::text AS updated FROM public.person_field`.returnsRow({id:'pg/text@1',code:'pg/text@1',enabled:'pg/bool@1',unique_enabled:'pg/bool@1',updated:'pg/text@1'}).build())
      .then(rows=>rows.map(r=>({id:r.id,code:r.code,enabled:r.enabled,uniqueEnabled:r.unique_enabled,updatedAt:new Date(r.updated)})))
    const hintRevision=fieldRevision(hint)
    const raw=object(input),submitted=[...Object.keys(raw).filter(k=>k!=='extraFields'),...Object.keys(raw.extraFields===undefined?{}:object(raw.extraFields))]
    const parallel=submitted.every(code=>code!=='email'&&code!=='mobile'&&hint.some(f=>f.code===code&&f.enabled&&!f.uniqueEnabled))
    return this.audit.mutate(source,{action:'person.update',resourceType:'person',resourceId:id},async tx=>{
      if(parallel)await lockSharedFields(tx,!!guard)
      else {
        if(guard)await tx.query(tx.raw.sql`SELECT 1 AS locked FROM pg_advisory_xact_lock_shared(81012,1)`.returnsRow({locked:'pg/int4@1'}).build())
        await lockAccess(tx)
      }
      const rules=parallel?await this.rules(tx):await this.prepare(tx)
      if(parallel)assertRevision(hintRevision,fieldRevision(rules))
      await guard?.(tx,rules)
      assertRevision(expectedFields,fieldRevision(rules))
      const row=await tx.orm.public.Person.where({id}).forNoKeyUpdate().first()
      if(!row) throw new PersonError('NOT_FOUND')
      assertRevision(expectedRevision,profileRevision(row))
      const patch=this.inputValues(input,rules)
      const previous=await readValues(tx,row,this.vault,rules)
      const values:Values=Object.assign(Object.create(null),previous,patch)
      for (const rule of rules) if(rule.enabled) values[rule.code]=normalize(rule,values[rule.code]??null)
      this.required(values,rules)
      if(parallel){
        // No login identifier or unique index is touched on this path.
        // Merge with the freshly row-locked profile; distinct rows can proceed
        // together while exclusive rule/access mutations wait.
        const updatedAt=nextRevisionDate(row.updatedAt),version=row.version+1n
        await tx.orm.public.Person.where({id}).update({...this.vault.sealBase(id,patch),version,...source.updatedFields(updatedAt)})
        await writeExtras(tx,this.vault,id,patch,rules)
        const result=dto({...row,version,updatedAt},values)
        return project?project(result,tx):result
      }
      const entries=this.entries(values,rules)
      const matches=await this.matches(tx,entries)
      if([...matches].some(other=>other!==id)) throw new PersonError('PERSON_UNIQUE_CONFLICT')
      await tx.execute(tx.raw.sql`DELETE FROM public.person_unique_value WHERE person_id = ${id}`.affectedCount().build())
      await this.insertUnique(tx,id,entries)
      const bindings=await tx.orm.public.LoginIdentity.where({accountId:id}).all()
      const mobileChanged=Object.hasOwn(patch,'mobile')&&values.mobile!==previous.mobile
      const removed=mobileChanged?bindings.filter(b=>b.provider==='phone'&&b.namespace==='e164'&&b.subject!==normalizeMobileLogin(values.mobile)):[]
      const remaining=bindings.filter(b=>!removed.some(r=>r.id===b.id))
      let username=row.username
      const emailChanged=Object.hasOwn(patch,'email')&&values.email!==previous.email
      if(emailChanged&&(!username||normalizeEmail(username)))username=normalizeEmail(values.email)
      if(username&&(removed.some(b=>b.subject===username)||mobileChanged&&normalizePhone(username)&&normalizeMobileLogin(values.mobile)!==username))username=normalizeEmail(values.email)
      if(!username&&row.passwordHash)username=remaining.find(b=>b.provider==='phone'&&b.namespace==='e164'&&b.subject===normalizeMobileLogin(values.mobile))?.subject??null
      const credentialChanged=removed.length>0||username!==row.username&&!!row.passwordHash
      if(credentialChanged){
        // A generic profile writer cannot assign a new verified alias. Keep
        // at least one effective authentication route and revoke old sessions.
        const personalPassword=!!row.passwordHash&&!isInitialPassword(row.passwordHash)&&(!!normalizeEmail(username)||!!normalizePhone(username)&&normalizeMobileLogin(values.mobile)===username||remaining.some(b=>b.provider==='phone'&&b.subject===normalizeMobileLogin(values.mobile)))
        const external=remaining.some(b=>b.provider!=='phone')
        if(row.status==='active'&&!personalPassword&&!external)throw new PersonError('LAST_LOGIN_REQUIRED')
        if(!revoke)throw new PersonError('LOGIN_FIELD_CHANGE_REQUIRES_REAUTH')
        for(const binding of removed)await tx.orm.public.LoginIdentity.where({id:binding.id}).delete()
        await revoke(tx)
      }
      const conflict=username?await tx.orm.public.Person.where({username}).first():null
      if(conflict&&conflict.id!==id)throw new PersonError('PERSON_UNIQUE_CONFLICT')
      await tx.orm.public.Person.where({id}).update({username,...this.vault.sealBase(id,patch),version:row.version+1n,...source.updatedFields(nextRevisionDate(row.updatedAt))})
      await writeExtras(tx,this.vault,id,patch,rules)
      const updated=await tx.orm.public.Person.where({id}).first()
      if(!updated) throw new PersonError('NOT_FOUND')
      const result=dto(updated,values)
      return project?project(result,tx):result
    })
  }
  /** Internal page; transport authorization and field projection belong to P3. */
  async list(page=1,pageSize=20,tx?:Transaction,lockedRules?:readonly FieldRule[],readable?:ReadonlySet<string>):Promise<ReturnType<typeof dto>[]> {
    if(!Number.isSafeInteger(page)||page<1||!Number.isSafeInteger(pageSize)||pageSize<1||pageSize>100||
        !Number.isSafeInteger((page-1)*pageSize)||(page-1)*pageSize>2147483647) throw new PersonError('INVALID_REQUEST')
    if(!tx)return this.snapshot(snapshot=>this.list(page,pageSize,snapshot,undefined,readable))
    const rules=lockedRules??await this.rules(tx)
    const rows=await readStoredProfiles(tx,page,pageSize)
    return rows.map(({row,extras})=>dto(row,decodeProfile(row,extras,rules,this.vault,readable)))
  }
  /** Batch only IDs already selected by the caller's authorized page query. */
  async listByIds(ids:readonly bigint[],tx:Transaction){
    if(!ids.length)return []
    if(ids.length>100)throw new PersonError('INVALID_REQUEST')
    const rules=await this.rules(tx)
    const rows=await readStoredProfiles(tx,1,ids.length,ids)
    const byId=new Map(rows.map(({row,extras})=>[row.id,dto(row,decodeProfile(row,extras,rules,this.vault))]))
    return ids.map(id=>{const row=byId.get(id);if(!row)throw new PersonError('NOT_FOUND');return row})
  }
  async get(id:bigint,tx?:Transaction,lockedRules?:readonly FieldRule[],readable?:ReadonlySet<string>):Promise<ReturnType<typeof dto>> {
    serializeId(id)
    if(!tx)return this.snapshot(snapshot=>this.get(id,snapshot,undefined,readable))
    const rules=lockedRules??await this.rules(tx),stored=(await readStoredProfiles(tx,1,1,[id]))[0]
    if(!stored) throw new PersonError('NOT_FOUND')
    return dto(stored.row,decodeProfile(stored.row,stored.extras,rules,this.vault,readable))
  }
  /** Delete the unified person and all dependent access data atomically. */
  async remove(source:OperationSource,id:bigint,confirmId:unknown,revoke:(tx:Transaction)=>Promise<unknown>){
    serializeId(id)
    if(confirmId!==String(id))throw new PersonError('PERSON_DELETE_CONFIRMATION')
    return this.audit.mutate(source,{action:'person.delete',resourceType:'person',resourceId:id},async tx=>{
      await tx.query(tx.raw.sql`SELECT 1 AS locked FROM pg_advisory_xact_lock(81012,1)`.returnsRow({locked:'pg/int4@1'}).build())
      await lockAccess(tx);await lockRules(tx)
      const row=await tx.orm.public.Person.where({id}).first()
      if(!row)throw new PersonError('NOT_FOUND')
      const admin=await tx.orm.public.Administrator.where({accountId:id}).first()
      if(source.accountId===id||admin?.kind==='super')throw new PersonError('SUPER_ADMIN_PROTECTED')
      if(row.status!=='disabled')throw new PersonError('DELETE_REQUIRES_DISABLED')
      await revoke(tx)
      await tx.execute(tx.raw.sql`DELETE FROM public.administrator_org WHERE account_id=${id}`.affectedCount().build())
      await tx.execute(tx.raw.sql`DELETE FROM public.administrator WHERE account_id=${id}`.affectedCount().build())
      await tx.execute(tx.raw.sql`DELETE FROM public.login_identity WHERE account_id=${id}`.affectedCount().build())
      await tx.execute(tx.raw.sql`DELETE FROM public.application_auto_grant WHERE person_id=${id}`.affectedCount().build())
      await tx.execute(tx.raw.sql`DELETE FROM public.application_person_grant WHERE person_id=${id}`.affectedCount().build())
      await tx.execute(tx.raw.sql`DELETE FROM public.person_identity WHERE person_id=${id}`.affectedCount().build())
      await tx.execute(tx.raw.sql`DELETE FROM public.person_organization WHERE person_id=${id}`.affectedCount().build())
      await tx.execute(tx.raw.sql`DELETE FROM public.person_relation WHERE from_person_id=${id} OR to_person_id=${id}`.affectedCount().build())
      await tx.execute(tx.raw.sql`DELETE FROM public.person_unique_value WHERE person_id=${id}`.affectedCount().build())
      await tx.orm.public.Person.where({id}).delete()
    })
  }
  async setStatus(source:OperationSource,id:bigint,status:'active'|'disabled') {
    serializeId(id)
    if(!['active','disabled'].includes(status)) throw new PersonError('INVALID_REQUEST')
    await this.audit.mutate(source,{action:'person.status',resourceType:'person',resourceId:id},async tx=>{
      await lockAccess(tx);await this.prepare(tx)
      const row=await tx.orm.public.Person.where({id}).first()
      if(!row) throw new PersonError('NOT_FOUND')
      if(status==='disabled'){const admin=await tx.orm.public.Administrator.where({accountId:id}).first();if(admin?.kind==='super'&&admin.enabled)throw new PersonError('SUPER_ADMIN_PROTECTED')}
      await tx.orm.public.Person.where({id}).update({status,version:row.version+1n,...source.updatedFields(nextRevisionDate(row.updatedAt))})
    })
  }
}
