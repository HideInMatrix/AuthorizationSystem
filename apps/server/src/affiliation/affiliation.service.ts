import { Injectable } from '@nestjs/common'
import { DatabaseService } from '#src/prisma/database.module'
import { AuditService, type Transaction } from '#src/common/audit.service'
import { SnowflakeService } from '#src/common/snowflake.service'
import type { OperationSource } from '#src/common/operation-source'
import { serializeId } from '#src/common/id'

export class AffiliationError extends Error {
  constructor(readonly code: 'INVALID_REQUEST'|'NOT_FOUND'|'TYPE_CODE_EXISTS'|'TYPE_DISABLED'|'SELF_RELATION') {
    super(code)
    this.name='AffiliationError'
  }
}
type Direction = 'out'|'in'
type IdentityTypeInput = {code:string;name:string;enabled?:boolean}
type RelationTypeInput = {code:string;forwardName:string;reverseName:string;enabled?:boolean}
function codeOf(value:string) {
  if(typeof value!=='string'||!/^[a-zA-Z][a-zA-Z0-9_]{0,63}$/.test(value)) throw new AffiliationError('INVALID_REQUEST')
  return value
}
function nameOf(value:string) {
  if(typeof value!=='string'||!value.trim()||value.length>200||value.includes('\u0000')) throw new AffiliationError('INVALID_REQUEST')
  return value.trim()
}
function enabledOf(value:boolean|undefined, fallback:boolean) {
  if(value===undefined) return fallback
  if(typeof value!=='boolean') throw new AffiliationError('INVALID_REQUEST')
  return value
}
function directionOf(value:Direction) {
  if(value!=='in'&&value!=='out') throw new AffiliationError('INVALID_REQUEST')
  return value
}
function checkPatch(value:object, allowed:string[]) {
  if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(k=>!allowed.includes(k))) throw new AffiliationError('INVALID_REQUEST')
}
function typeDto<T extends {id:bigint;createdAt:Date;updatedAt:Date}>(row:T) {
  return {...row,id:serializeId(row.id),createdAt:row.createdAt.toISOString(),updatedAt:row.updatedAt.toISOString()}
}
// Same transaction lock as organization topology. Identity and type
// writes must not race node removal. Relation writes share it for simplicity.
async function lockAffiliations(tx:Transaction) {
  await tx.query(tx.raw.sql`SELECT 1 AS locked FROM pg_advisory_xact_lock(81012, 1)`.returnsRow({locked:'pg/int4@1'}).build())
}
async function requirePerson(tx:Transaction,id:bigint) {
  serializeId(id)
  if(!await tx.orm.public.Person.where({id}).select('id').first()) throw new AffiliationError('NOT_FOUND')
}
async function requireNode(tx:Transaction,id:bigint) {
  serializeId(id)
  if(!await tx.orm.public.Organization.where({id}).select('id').first()) throw new AffiliationError('NOT_FOUND')
}

@Injectable()
export class AffiliationService {
  constructor(private readonly database:DatabaseService,private readonly ids:SnowflakeService,private readonly audit:AuditService) {}

  async createIdentityType(source:OperationSource,input:IdentityTypeInput) {
    const code=codeOf(input.code),name=nameOf(input.name),enabled=enabledOf(input.enabled,true)
    if(code==='all')throw new AffiliationError('INVALID_REQUEST')
    const id=await this.ids.next()
    return this.audit.mutate(source,{action:'identity.type.create',resourceType:'identity_type',resourceId:id},async tx=>{
      await lockAffiliations(tx)
      if(await tx.orm.public.IdentityType.where({code}).first()) throw new AffiliationError('TYPE_CODE_EXISTS')
      const now=new Date()
      return typeDto(await tx.orm.public.IdentityType.create({id,code,name,enabled,createdAt:now,updatedAt:now}))
    })
  }
  async updateIdentityType(source:OperationSource,id:bigint,patch:Partial<Omit<IdentityTypeInput,'code'>>) {
    serializeId(id)
    checkPatch(patch,['name','enabled'])
    return this.audit.mutate(source,{action:'identity.type.update',resourceType:'identity_type',resourceId:id},async tx=>{
      await lockAffiliations(tx)
      const row=await tx.orm.public.IdentityType.where({id}).first()
      if(!row) throw new AffiliationError('NOT_FOUND')
      await tx.orm.public.IdentityType.where({id}).update({name:patch.name===undefined?row.name:nameOf(patch.name),enabled:enabledOf(patch.enabled,row.enabled),updatedAt:new Date()})
      return typeDto((await tx.orm.public.IdentityType.where({id}).first())!)
    })
  }
  async listIdentityTypes(includeDisabled=false) {
    const rows=await this.database.client.orm.public.IdentityType.orderBy(r=>r.id.asc()).all()
    return rows.filter(r=>includeDisabled||r.enabled).map(typeDto)
  }
  async addIdentity(source:OperationSource,personId:bigint,identityTypeId:bigint,organizationId:bigint,guard?:(tx:Transaction)=>Promise<unknown>) {
    for(const id of [personId,identityTypeId,organizationId]) serializeId(id)
    return this.audit.mutate(source,{action:'identity.add',resourceType:'person',resourceId:personId,relatedResourceId:organizationId,typeId:identityTypeId},async tx=>{
      await lockAffiliations(tx)
      await guard?.(tx)
      await requirePerson(tx,personId)
      await requireNode(tx,organizationId)
      const type=await tx.orm.public.IdentityType.where({id:identityTypeId}).first()
      if(!type) throw new AffiliationError('NOT_FOUND')
      const existing=await tx.orm.public.PersonIdentity.where({personId,identityTypeId,organizationId}).first()
      if(existing) return
      if(!type.enabled) throw new AffiliationError('TYPE_DISABLED')
      await tx.orm.public.PersonIdentity.create({personId,identityTypeId,organizationId,createdAt:new Date()})
    })
  }
  async removeIdentity(source:OperationSource,personId:bigint,identityTypeId:bigint,organizationId:bigint,guard?:(tx:Transaction)=>Promise<unknown>) {
    for(const id of [personId,identityTypeId,organizationId]) serializeId(id)
    await this.audit.mutate(source,{action:'identity.remove',resourceType:'person',resourceId:personId,relatedResourceId:organizationId,typeId:identityTypeId},async tx=>{
      await lockAffiliations(tx)
      await guard?.(tx)
      await requirePerson(tx,personId)
      await requireNode(tx,organizationId)
      if(!await tx.orm.public.IdentityType.where({id:identityTypeId}).first()) throw new AffiliationError('NOT_FOUND')
      await tx.execute(tx.raw.sql`DELETE FROM public.person_identity WHERE person_id=${personId} AND identity_type_id=${identityTypeId} AND organization_id=${organizationId}`.affectedCount().build())
    })
  }
  async identities(personId:bigint,includeDisabled=false,snapshot?:Transaction) {
    serializeId(personId)
    const read=async(tx:Transaction)=>{
      await requirePerson(tx,personId)
      const rows=await tx.query(tx.raw.sql`
        SELECT i.identity_type_id::text AS type_id, t.code, t.name, t.enabled::text AS enabled,
          o.id::text AS organization_id, o.name AS organization_name
        FROM public.person_identity i
        JOIN public.identity_type t ON t.id=i.identity_type_id
        JOIN public.organization o ON o.id=i.organization_id
        WHERE i.person_id=${personId} AND (t.enabled OR ${includeDisabled}::boolean)
        ORDER BY i.organization_id,i.identity_type_id
      `.returnsRow({type_id:'pg/text@1',code:'pg/text@1',name:'pg/text@1',enabled:'pg/text@1',organization_id:'pg/text@1',organization_name:'pg/text@1'}).build())
      return rows.map(r=>({identityTypeId:r.type_id,code:r.code,name:r.name,enabled:r.enabled==='true',organizationId:r.organization_id,organizationName:r.organization_name}))
    }
    return snapshot?read(snapshot):this.database.client.transaction(read)
  }
  /** Login projection only; caller still needs application permission and claim filtering. */
  async loginIdentities(personId:bigint,tx?:Transaction) {
    return (await this.identities(personId,false,tx)).map(({code,name,organizationId,organizationName})=>({code,name,organizationId,organizationName}))
  }

  async createRelationType(source:OperationSource,input:RelationTypeInput) {
    const code=codeOf(input.code),forwardName=nameOf(input.forwardName),reverseName=nameOf(input.reverseName),enabled=enabledOf(input.enabled,true)
    const id=await this.ids.next()
    return this.audit.mutate(source,{action:'relation.type.create',resourceType:'relation_type',resourceId:id},async tx=>{
      await lockAffiliations(tx)
      if(await tx.orm.public.RelationType.where({code}).first()) throw new AffiliationError('TYPE_CODE_EXISTS')
      const now=new Date()
      return typeDto(await tx.orm.public.RelationType.create({id,code,forwardName,reverseName,enabled,createdAt:now,updatedAt:now}))
    })
  }
  async updateRelationType(source:OperationSource,id:bigint,patch:Partial<Omit<RelationTypeInput,'code'>>) {
    serializeId(id)
    checkPatch(patch,['forwardName','reverseName','enabled'])
    return this.audit.mutate(source,{action:'relation.type.update',resourceType:'relation_type',resourceId:id},async tx=>{
      await lockAffiliations(tx)
      const row=await tx.orm.public.RelationType.where({id}).first()
      if(!row) throw new AffiliationError('NOT_FOUND')
      await tx.orm.public.RelationType.where({id}).update({forwardName:patch.forwardName===undefined?row.forwardName:nameOf(patch.forwardName),reverseName:patch.reverseName===undefined?row.reverseName:nameOf(patch.reverseName),enabled:enabledOf(patch.enabled,row.enabled),updatedAt:new Date()})
      return typeDto((await tx.orm.public.RelationType.where({id}).first())!)
    })
  }
  async listRelationTypes(includeDisabled=false) {
    const rows=await this.database.client.orm.public.RelationType.orderBy(r=>r.id.asc()).all()
    return rows.filter(r=>includeDisabled||r.enabled).map(typeDto)
  }
  async addRelation(source:OperationSource,personId:bigint,input:{relationTypeId:bigint;relatedPersonId:bigint;direction:Direction}) {
    const {relationTypeId,relatedPersonId}=input
    const direction=directionOf(input.direction)
    for(const id of [personId,relationTypeId,relatedPersonId]) serializeId(id)
    if(personId===relatedPersonId) throw new AffiliationError('SELF_RELATION')
    const fromPersonId=direction==='out'?personId:relatedPersonId
    const toPersonId=direction==='out'?relatedPersonId:personId
    const id=await this.ids.next()
    return this.audit.mutate(source,{action:'relation.create',resourceType:'person_relation',relatedResourceId:relatedPersonId,typeId:relationTypeId},async tx=>{
      await lockAffiliations(tx)
      await requirePerson(tx,fromPersonId)
      await requirePerson(tx,toPersonId)
      const type=await tx.orm.public.RelationType.where({id:relationTypeId}).first()
      if(!type) throw new AffiliationError('NOT_FOUND')
      const existing=await tx.orm.public.PersonRelation.where({relationTypeId,fromPersonId,toPersonId}).first()
      if(existing) return {relationId:serializeId(existing.id),result:'matched' as const}
      if(!type.enabled) throw new AffiliationError('TYPE_DISABLED')
      const now=new Date()
      await tx.orm.public.PersonRelation.create({id,relationTypeId,fromPersonId,toPersonId,createdAt:now,updatedAt:now})
      return {relationId:serializeId(id),result:'created' as const}
    },result=>BigInt(result.relationId))
  }
  async removeRelation(source:OperationSource,personId:bigint,relationId:bigint) {
    serializeId(personId);serializeId(relationId)
    await this.audit.mutate(source,{action:'relation.remove',resourceType:'person_relation',resourceId:relationId,relatedResourceId:personId},async tx=>{
      await lockAffiliations(tx)
      await requirePerson(tx,personId)
      const row=await tx.orm.public.PersonRelation.where({id:relationId}).first()
      if(!row||(row.fromPersonId!==personId&&row.toPersonId!==personId)) throw new AffiliationError('NOT_FOUND')
      await tx.orm.public.PersonRelation.where({id:relationId}).delete()
    })
  }

  /** Direct relationships only. Optional organization filter describes the related
   * person's active identity, not a permission or a cross-organization rule. */
  async relations(personId:bigint,filter:{relationTypeId?:bigint;direction?:Direction;organizationId?:bigint;includeDisabled?:boolean;page?:number;pageSize?:number;administratorAccountId?:bigint}={}) {
    return (await this.relationsPage(personId,filter)).items
  }
  async relationsPage(personId:bigint,filter:{relationTypeId?:bigint;direction?:Direction;organizationId?:bigint;includeDisabled?:boolean;page?:number;pageSize?:number;administratorAccountId?:bigint}={}) {
    serializeId(personId)
    const direction=filter.direction===undefined?'both':directionOf(filter.direction)
    const type=filter.relationTypeId===undefined?'0':serializeId(filter.relationTypeId)
    const org=filter.organizationId===undefined?'0':serializeId(filter.organizationId)
    const scopeAdmin=filter.administratorAccountId===undefined?'0':serializeId(filter.administratorAccountId)
    const page=filter.page??1,size=filter.pageSize??20,offset=(page-1)*size
    if(!Number.isSafeInteger(page)||page<1||!Number.isSafeInteger(size)||size<1||size>100||!Number.isSafeInteger(offset)||offset>2147483647) throw new AffiliationError('INVALID_REQUEST')
    const includeDisabled=enabledOf(filter.includeDisabled,false)
    return this.database.client.transaction(async tx=>{
      await requirePerson(tx,personId)
      const rows=await tx.query(tx.raw.sql`
        WITH RECURSIVE scope(id) AS (
          SELECT organization_id FROM public.administrator_org WHERE account_id=${scopeAdmin}::bigint
          UNION SELECT o.id FROM public.organization o JOIN scope s ON o.parent_id=s.id
        ), direct AS (
          SELECT r.id,r.relation_type_id,r.to_person_id AS related_person_id,'out'::text AS direction
          FROM public.person_relation r WHERE r.from_person_id=${personId}
          UNION ALL
          SELECT r.id,r.relation_type_id,r.from_person_id AS related_person_id,'in'::text AS direction
          FROM public.person_relation r WHERE r.to_person_id=${personId}
        ), filtered AS (
        SELECT d.id AS sort_id,d.id::text AS relation_id,d.relation_type_id::text AS type_id,t.code,t.enabled::text AS enabled,
          d.related_person_id::text AS related_person_id,d.direction,
          CASE WHEN d.direction='out' THEN t.forward_name ELSE t.reverse_name END AS relation_name
        FROM direct d JOIN public.relation_type t ON t.id=d.relation_type_id
        WHERE (t.enabled OR ${includeDisabled}::boolean)
          AND (${scopeAdmin}::bigint=0 OR EXISTS(SELECT 1 FROM public.active_person_organization m JOIN scope s ON s.id=m.organization_id WHERE m.person_id=d.related_person_id))
          AND (${direction}::text='both' OR d.direction=${direction})
          AND (${type}::bigint=0 OR d.relation_type_id=${type}::bigint)
          AND (${org}::bigint=0 OR EXISTS (
            SELECT 1 FROM public.person_identity i JOIN public.identity_type it ON it.id=i.identity_type_id
            WHERE i.person_id=d.related_person_id AND i.organization_id=${org}::bigint AND it.enabled
          ))
        ), page_rows AS (SELECT * FROM filtered ORDER BY sort_id LIMIT ${size} OFFSET ${offset})
        SELECT COALESCE(p.relation_id,'') AS relation_id,COALESCE(p.type_id,'') AS type_id,COALESCE(p.code,'') AS code,
          COALESCE(p.enabled,'') AS enabled,COALESCE(p.related_person_id,'') AS related_person_id,
          COALESCE(p.direction,'') AS direction,COALESCE(p.relation_name,'') AS relation_name,totals.total::text AS total
        FROM (SELECT count(*) AS total FROM filtered) totals LEFT JOIN page_rows p ON true ORDER BY p.sort_id
      `.returnsRow({relation_id:'pg/text@1',type_id:'pg/text@1',code:'pg/text@1',enabled:'pg/text@1',related_person_id:'pg/text@1',direction:'pg/text@1',relation_name:'pg/text@1',total:'pg/text@1'}).build())
      return {total:Number(rows[0]?.total??0),items:rows.filter(r=>r.relation_id).map(r=>({relationId:r.relation_id,relationTypeId:r.type_id,code:r.code,enabled:r.enabled==='true',relatedPersonId:r.related_person_id,direction:r.direction as Direction,relationName:r.relation_name}))}
    })
  }
}
