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
import { PersonVault,encryptProfiles } from '#src/person/person-vault'

type Values = Record<string,FieldValue>
type PersonRow = {id:bigint; name:string|null; mobile:string|null; idCard:string|null; status:string; extraFields:unknown; createdAt:Date; updatedAt:Date}
type FieldInput = {code:string;name:string;type:FieldType;required?:boolean;uniqueEnabled?:boolean;enabled?:boolean;options?:FieldOption[]|null;sort?:number}
type FieldPatch = Partial<Omit<FieldInput,'code'|'type'>>

// Deliberately serialize field-rule changes and personnel mutations in phase one.
// This avoids unique-value races without retrying unrelated SQL failures.
async function lockRules(tx: Transaction) {
  await tx.query(tx.raw.sql`SELECT 1 AS locked FROM pg_advisory_xact_lock(81012, 2)`.returnsRow({locked:'pg/int4@1'}).build())
}
function object(value:unknown): Record<string,unknown> {
  if (!value || typeof value!=='object' || Array.isArray(value) || ![Object.prototype,null].includes(Object.getPrototypeOf(value))) throw new PersonError('INVALID_REQUEST')
  return value as Record<string,unknown>
}
function readValues(row:PersonRow,vault:PersonVault): Values {
  const p=vault.open(row)
  return Object.assign(Object.create(null),p.extraFields,{name:p.name,mobile:p.mobile,idCard:p.idCard}) as Values
}
function alternateMobile(value:FieldValue){
  const phone=normalizeMobileLogin(value)
  if(!phone||!/^\+861[3-9][0-9]{9}$/.test(phone))return null
  return value===phone?phone.slice(3):phone
}
function split(values:Values) {
  const extras:Values=Object.create(null)
  for (const [key,value] of Object.entries(values)) if ((!isBase(key)||key==='email') && value!==null) extras[key]=value
  return {name:values.name as string|null??null,mobile:values.mobile as string|null??null,idCard:values.idCard as string|null??null,extraFields:extras}
}
function dto(row:PersonRow,vault:PersonVault) {
  const profile=vault.open(row),{email,...extraFields}=profile.extraFields
  return {personId:serializeId(row.id),...profile,email:typeof email==='string'?email:null,extraFields,status:row.status,createdAt:row.createdAt.toISOString(),updatedAt:row.updatedAt.toISOString()}
}
function ruleDto(rule:FieldRule) { return {...rule,id:serializeId(rule.id),builtIn:isBase(rule.code)} }

@Injectable()
export class PersonService implements OnModuleInit {
  private readonly vault=new PersonVault()
  private readonly keys=new UniqueKeys(process.env.PERSON_UNIQUE_KEY)
  constructor(private readonly database:DatabaseService,private readonly ids:SnowflakeService,private readonly audit:AuditService) {}

  async onModuleInit(){
    await encryptProfiles(this.database,this.vault)
    await rotateUniqueIndex(this.database,this.vault,this.keys)
    const fields=await this.database.client.orm.public.PersonField.all()
    // Add only the missing field definition on an initialized installation.
    // Never guess existing people’s email addresses or change existing usernames.
    if(!fields.some(f=>f.code==='email')&&BASE_FIELDS.filter(code=>code!=='email').every(code=>fields.some(f=>f.code===code)))await this.initializeFields(OperationSource.system())
  }

  private async rules(tx:Transaction):Promise<FieldRule[]> {
    const rows=await tx.orm.public.PersonField.orderBy(f=>f.id.asc()).all()
    if (!BASE_FIELDS.every(code=>rows.some(r=>r.code===code))) throw new PersonError('FIELD_RULES_NOT_INITIALIZED')
    return rows
  }
  private async checkKey(tx:Transaction) {
    const prefix=this.keys.prefix+'%'
    const rows=await tx.query(tx.raw.sql`SELECT 1 AS invalid FROM public.person_unique_value WHERE value_key NOT LIKE ${prefix} LIMIT 1`.returnsRow({invalid:'pg/int4@1'}).build())
    if (rows.length) throw new PersonError('UNIQUE_KEY_MISMATCH')
  }
  private async prepare(tx:Transaction) {
    await lockRules(tx)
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
  async listFields() { return (await this.database.client.orm.public.PersonField.orderBy(f=>f.id.asc()).all()).map(ruleDto) }

  async createField(source:OperationSource,input:FieldInput) {
    const id=await this.ids.next()
    const rule:FieldRule={id,code:input.code,name:input.name,type:input.type,required:input.required??false,uniqueEnabled:input.uniqueEnabled??false,enabled:input.enabled??true,options:input.options??null,sort:input.sort??0}
    validateRule(rule)
    if(isBase(rule.code)||rule.code==='phone') throw new PersonError('INVALID_FIELD_CODE')
    return this.audit.mutate(source,{action:'person.field.create',resourceType:'person_field',resourceId:id},async tx=>{
      await this.prepare(tx)
      if(await tx.orm.public.PersonField.where({code:rule.code}).first()) throw new PersonError('FIELD_CODE_EXISTS')
      if(rule.required && await tx.orm.public.Person.select('id').first()) throw new PersonError('FIELD_RULE_CONFLICT',rule.code)
      const now=new Date()
      await tx.orm.public.PersonField.create({...rule, options:rule.options as FieldOption[]|null,createdAt:now,updatedAt:now})
      return ruleDto(rule)
    })
  }
  async updateField(source:OperationSource,id:bigint,patch:FieldPatch) {
    serializeId(id)
    return this.audit.mutate(source,{action:'person.field.update',resourceType:'person_field',resourceId:id},async tx=>{
      const rules=await this.prepare(tx)
      const old=rules.find(r=>r.id===id)
      if(!old) throw new PersonError('NOT_FOUND')
      for(const key of Object.keys(object(patch))) if(!['name','required','uniqueEnabled','enabled','options','sort'].includes(key)) throw new PersonError('INVALID_FIELD_RULE')
      const next={...old,...patch}
      validateRule(next)
      // Check existing values before making a restrictive configuration change.
      const rows=await tx.orm.public.Person.all()
      const keys=new Set<string>()
      const registrations:{fieldId:bigint;personId:bigint;valueKey:string}[]=[]
      for(const row of rows) {
        const value=readValues(row,this.vault)[next.code]??null
        let normalized:FieldValue
        try { normalized=next.enabled?normalize(next,value):value } catch { throw new PersonError('FIELD_RULE_CONFLICT',next.code) }
        if(next.required&&normalized===null) throw new PersonError('FIELD_RULE_CONFLICT',next.code)
        if(next.uniqueEnabled&&normalized!==null) {
          const valueKey=this.keys.value(next,normalized),comparisonKey=next.code==='mobile'?(normalizeMobileLogin(normalized)??valueKey):valueKey
          if(keys.has(comparisonKey)) throw new PersonError('FIELD_RULE_CONFLICT',next.code)
          keys.add(comparisonKey);registrations.push({fieldId:id,personId:row.id,valueKey})
        }
      }
      await tx.execute(tx.raw.sql`DELETE FROM public.person_unique_value WHERE field_id = ${id}`.affectedCount().build())
      for(const registration of registrations) await tx.orm.public.PersonUniqueValue.create(registration)
      await tx.orm.public.PersonField.where({id}).update({name:next.name,required:next.required,uniqueEnabled:next.uniqueEnabled,enabled:next.enabled,options:next.options as FieldOption[]|null,sort:next.sort,updatedAt:new Date()})
      return ruleDto(next)
    })
  }
  async deleteField(source:OperationSource,id:bigint,confirmCode:unknown){
    serializeId(id)
    return this.audit.mutate(source,{action:'person.field.delete',resourceType:'person_field',resourceId:id},async tx=>{
      await lockAccess(tx)
      const rules=await this.prepare(tx),field=rules.find(r=>r.id===id)
      if(!field)throw new PersonError('NOT_FOUND')
      if(isBase(field.code))throw new PersonError('BUILTIN_FIELD_PROTECTED')
      if(confirmCode!==field.code)throw new PersonError('FIELD_DELETE_CONFIRMATION')
      // Encrypted profiles cannot be patched with a JSON SQL operator.
      // Traverse bounded pages in the same transaction; remove even disabled
      // fields' values so recreating a code never resurrects deleted data.
      let cursor=0n,affectedPersons=0
      while(true){
        const rows=await tx.orm.public.Person.where(r=>r.id.gt(cursor)).orderBy(r=>r.id.asc()).limit(200).all()
        if(!rows.length)break
        for(const row of rows){
          const profile=this.vault.open(row)
          if(!Object.hasOwn(profile.extraFields,field.code))continue
          delete profile.extraFields[field.code]
          await tx.orm.public.Person.where({id:row.id}).update({...this.vault.seal(row.id,profile),...source.updatedFields(new Date())})
          affectedPersons++
        }
        cursor=rows[rows.length-1].id
      }
      await tx.execute(tx.raw.sql`DELETE FROM public.application_field_grant WHERE field_id=${id}`.affectedCount().build())
      await tx.execute(tx.raw.sql`DELETE FROM public.person_unique_value WHERE field_id=${id}`.affectedCount().build())
      await tx.orm.public.PersonField.where({id}).delete()
      return {ok:true,affectedPersons}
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
    const profile=this.vault.open(row),old=code==='mobile'?profile.mobile:profile.extraFields.email
    if(old===value)return false
    if(code==='email'&&old!=null)throw new PersonError('FIELD_VALIDATION_FAILED',code)
    if(requireGrant&&(!source.appId||!(await tx.orm.public.ApplicationFieldGrant.where({appId:source.appId,fieldId:rule.id}).first())?.canWrite))throw new PersonError('FIELD_NOT_AVAILABLE',code)
    if(rule.uniqueEnabled){
      const valueKey=this.keys.value(rule,value),alternate=code==='mobile'?alternateMobile(value):null
      for(const key of [valueKey,...(alternate?[this.keys.value(rule,alternate)]:[])]){const existing=await tx.orm.public.PersonUniqueValue.where({fieldId:rule.id,valueKey:key}).first();if(existing&&existing.personId!==id)throw new PersonError('PERSON_UNIQUE_CONFLICT')}
      await tx.execute(tx.raw.sql`DELETE FROM public.person_unique_value WHERE field_id=${rule.id} AND person_id=${id}`.affectedCount().build())
      await tx.orm.public.PersonUniqueValue.create({fieldId:rule.id,personId:id,valueKey})
    }
    if(code==='mobile')profile.mobile=value
    else profile.extraFields.email=value
    await tx.orm.public.Person.where({id}).update({...this.vault.seal(id,profile),...source.updatedFields(new Date())})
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
  private async matches(tx:Transaction,entries:ReturnType<PersonService['entries']>) {
    const matches=new Set<bigint>()
    for(const {fieldId,valueKey,alternateKey} of entries) {
      for(const key of [valueKey,...(alternateKey?[alternateKey]:[])]){const row=await tx.orm.public.PersonUniqueValue.where({fieldId,valueKey:key}).first();if(row)matches.add(row.personId)}
    }
    return matches
  }
  /** Registration can create a new person in its caller's transaction, never
   * claim a person solely from a match on contact details. */
  async createForRegistration(tx:Transaction,source:OperationSource,id:bigint,input:unknown,credentials:{registrationMethod:string;passwordHash:string|null;verifiedMobile?:string|null}){
    if(!authenticationRegistry.channel(credentials.registrationMethod)?.registration)throw new PersonError('FIELD_NOT_AVAILABLE')
    const rules=await this.prepare(tx),values=this.inputValues(input,rules),entries=this.entries(values,rules)
    if(!source.appId)throw new PersonError('FIELD_NOT_AVAILABLE')
    const grants=await tx.orm.public.ApplicationFieldGrant.where({appId:source.appId}).all()
    const granted=new Set(grants.filter(g=>g.canWrite).map(g=>g.fieldId))
    const writable=new Set(rules.filter(r=>granted.has(r.id)).map(r=>r.code))
    const plan=registrationFieldPlan(rules,writable)
    if(plan.missingWriteFields.length)throw new PersonError('FIELD_NOT_AVAILABLE',plan.missingWriteFields[0].code)
    for(const [code,value] of Object.entries(values))if(value!==null&&!writable.has(code))throw new PersonError('FIELD_NOT_AVAILABLE',code)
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
    await tx.orm.public.Person.create({id,status:'active',username,creationMethod:'registration',registrationMethod:credentials.registrationMethod,passwordHash:credentials.passwordHash,...this.vault.seal(id,split(values)),...source.createdFields(new Date())})
    for(const {fieldId,valueKey} of entries)await tx.orm.public.PersonUniqueValue.create({fieldId,valueKey,personId:id})
    return username
  }
  async createOrMatch(source:OperationSource,input:unknown) {
    const id=await this.ids.next()
    return this.audit.mutate(source,{action:'person.create_or_match',resourceType:'person'},async tx=>{
      await lockAccess(tx)
      const rules=await this.prepare(tx)
      const values=this.inputValues(input,rules)
      const entries=this.entries(values,rules)
      const matches=await this.matches(tx,entries)
      if(matches.size>1) throw new PersonError('PERSON_MATCH_CONFLICT')
      if(matches.size===1) return {personId:serializeId([...matches][0]),result:'matched' as const}
      this.required(values,rules)
      const username=typeof values.email==='string'?values.email:null
      if(username&&await tx.orm.public.Person.where({username}).first())throw new PersonError('PERSON_UNIQUE_CONFLICT')
      await tx.orm.public.Person.create({id,status:'active',username,passwordHash:null,creationMethod:source.appId?'application':source.accountId?'administrator':'system',...this.vault.seal(id,split(values)),...source.createdFields(new Date())})
      for(const {fieldId,valueKey} of entries) await tx.orm.public.PersonUniqueValue.create({fieldId,valueKey,personId:id})
      return {personId:serializeId(id),result:'created' as const}
    },result=>BigInt(result.personId))
  }
  async update(source:OperationSource,id:bigint,input:unknown,revoke?:(tx:Transaction)=>Promise<unknown>) {
    serializeId(id)
    return this.audit.mutate(source,{action:'person.update',resourceType:'person',resourceId:id},async tx=>{
      await lockAccess(tx)
      const rules=await this.prepare(tx)
      const row=await tx.orm.public.Person.where({id}).forNoKeyUpdate().first()
      if(!row) throw new PersonError('NOT_FOUND')
      const patch=this.inputValues(input,rules)
      const previous=readValues(row,this.vault)
      const values:Values=Object.assign(Object.create(null),previous,patch)
      for (const rule of rules) if(rule.enabled) values[rule.code]=normalize(rule,values[rule.code]??null)
      this.required(values,rules)
      const entries=this.entries(values,rules)
      const matches=await this.matches(tx,entries)
      if([...matches].some(other=>other!==id)) throw new PersonError('PERSON_UNIQUE_CONFLICT')
      await tx.execute(tx.raw.sql`DELETE FROM public.person_unique_value WHERE person_id = ${id}`.affectedCount().build())
      for(const {fieldId,valueKey} of entries) await tx.orm.public.PersonUniqueValue.create({fieldId,valueKey,personId:id})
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
      await tx.orm.public.Person.where({id}).update({username,...this.vault.seal(id,split(values)),...source.updatedFields(new Date())})
      const updated=await tx.orm.public.Person.where({id}).first()
      if(!updated) throw new PersonError('NOT_FOUND')
      return dto(updated,this.vault)
    })
  }
  /** Internal page; transport authorization and field projection belong to P3. */
  async list(page=1,pageSize=20) {
    if(!Number.isSafeInteger(page)||page<1||!Number.isSafeInteger(pageSize)||pageSize<1||pageSize>100||
        !Number.isSafeInteger((page-1)*pageSize)||(page-1)*pageSize>2147483647) throw new PersonError('INVALID_REQUEST')
    const rows=await this.database.client.orm.public.Person.orderBy(r=>r.id.asc()).offset((page-1)*pageSize).limit(pageSize).all()
    return rows.map(row=>dto(row,this.vault))
  }
  async get(id:bigint) {
    serializeId(id)
    const row=await this.database.client.orm.public.Person.where({id}).first()
    if(!row) throw new PersonError('NOT_FOUND')
    return dto(row,this.vault)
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
      if(!await tx.orm.public.Person.where({id}).first()) throw new PersonError('NOT_FOUND')
      if(status==='disabled'){const admin=await tx.orm.public.Administrator.where({accountId:id}).first();if(admin?.kind==='super'&&admin.enabled)throw new PersonError('SUPER_ADMIN_PROTECTED')}
      await tx.orm.public.Person.where({id}).update({status,...source.updatedFields(new Date())})
    })
  }
}
