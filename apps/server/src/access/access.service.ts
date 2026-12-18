import type {FieldRule} from '#src/person/person-fields'
import {assertRevision,fieldRevision,grantRevision,formRevision,readFieldSnapshot} from '#src/person/field-transaction'
import {PersonVault,projectProfile,decodeProfile,readStoredProfiles} from '#src/person/person-vault'
import {CENTER_APP_ID,createCenterApplication} from '#src/access/center-application'
import { randomBytes } from 'node:crypto'
import { ProtocolSecrets } from '#src/oidc/secrets'
import { Injectable } from '@nestjs/common'
import { DatabaseService } from '#src/prisma/database.module'
import { AuditService, type Transaction } from '#src/common/audit.service'
import { SnowflakeService } from '#src/common/snowflake.service'
import { OperationSource } from '#src/common/operation-source'
import { serializeId } from '#src/common/id'
import { lockAccess } from '#src/access/lock'
import {channelState,permitsChannel,readChannelPolicy,defaultChannelPolicy,validateCenterChannelPolicy,providerKind,type ChannelPolicy,type LoginChannel} from '#src/access/channel-policy'
import { isDeletedApplication } from '#src/access/application-lifecycle'
import { revokeApplicationRecords } from '#src/oidc/application-records'
import {AccessError} from '#src/common/errors'
export {AccessError} from '#src/common/errors'
import {authenticationRegistry} from '#src/authentication/registry'
import {identityKey,type IdentityKey} from '#src/authentication/contracts'
export const OPERATIONS=['person.create','person.list','person.read','person.update','person.field.read','organization.list','organization.read','membership.read','identity.type.read','identity.read','identity.add','identity.remove','relation.type.read','relation.read','relation.create','relation.remove'] as const
// Identity writes can change admission across applications. Only trusted backends may perform them.
export const requiresServiceToken=(operation:string)=>operation==='identity.add'||operation==='identity.remove'
export const ADMIN_CAPABILITIES=['organization.read','organization.write','person.read','person.write','identity.write','relation.write','account.read','account.write','audit.read','session.revoke'] as const
function nameOf(value:string){if(typeof value!=='string'||!value.trim()||value.length>200||value.includes('\u0000'))throw new AccessError('INVALID_NAME');return value.trim()}
function urlOf(value:unknown):string|null{
  if(value===undefined||value===null||value==='')return null
  if(typeof value!=='string'||value.length>2048||value!==value.trim())throw new AccessError('INVALID_APP_URL')
  let url:URL
  try{url=new URL(value)}catch{throw new AccessError('INVALID_APP_URL')}
  if(!['http:','https:'].includes(url.protocol)||url.username||url.password)throw new AccessError('INVALID_APP_URL')
  return url.href
}
async function requireApp(tx:Transaction,id:bigint,allowCenter=false){serializeId(id);if(id===CENTER_APP_ID&&!allowCenter)throw new AccessError('FORBIDDEN');const r=await tx.orm.public.Application.where({id}).first();if(!r||isDeletedApplication(r))throw new AccessError('NOT_FOUND');return r}
async function requirePerson(tx:Transaction,id:bigint){serializeId(id);if(!await tx.orm.public.Person.where({id}).first())throw new AccessError('NOT_FOUND')}
async function requireOrg(tx:Transaction,id:bigint){serializeId(id);if(!await tx.orm.public.Organization.where({id}).first())throw new AccessError('NOT_FOUND')}
type AppRow={id:bigint;name:string;url:string|null;status:string;registrationPolicy:string;accessPolicy:string;authConfig:unknown;updatedAt:Date}
function appDto(row:AppRow){return {id:serializeId(row.id),system:row.id===CENTER_APP_ID,name:row.name,url:row.url,status:row.status,registrationPolicy:row.registrationPolicy,accessPolicy:row.accessPolicy,authConfig:storedConfig(row.authConfig),updatedAt:row.updatedAt.toISOString()}}
export type AutoMethod=LoginChannel
export type VerifiedIdentity=IdentityKey
type Policy={registrationPolicy:'closed'|'open';accessPolicy:'authorized'|'authenticated'|'auto'}
function policies(input:Policy){if(!['closed','open'].includes(input.registrationPolicy)||!['authorized','authenticated','auto'].includes(input.accessPolicy))throw new AccessError('INVALID_POLICY');return {registrationPolicy:input.registrationPolicy,accessPolicy:input.accessPolicy}}
/** Only public settings. Never accept client secrets via authConfig. */
function configOf(input:unknown){
  if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).some(k=>!['returnIdentities','channelPolicy'].includes(k)))throw new AccessError('INVALID_CONFIG')
  const cfg=input as {returnIdentities?:boolean;channelPolicy?:unknown}
  if(cfg.returnIdentities!==undefined&&typeof cfg.returnIdentities!=='boolean')throw new AccessError('INVALID_CONFIG')
  return {returnIdentities:cfg.returnIdentities??false,channelPolicy:readChannelPolicy(cfg)}
}
function storedConfig(value:unknown){
  const cfg=value as {returnIdentities?:boolean;channelPolicy?:unknown}
  return configOf({returnIdentities:cfg.returnIdentities,channelPolicy:cfg.channelPolicy})
}
@Injectable()
export class AccessService {
  constructor(private readonly db:DatabaseService,private readonly ids:SnowflakeService,private readonly audit:AuditService){}
  async onModuleInit(){
    // Provision an explicit, password-only center configuration for an already
    // initialized installation; never infer associations from business apps.
    const db=this.db.client
    if(!await db.orm.public.Administrator.select('accountId').first()||await db.orm.public.Application.where({id:CENTER_APP_ID}).first())return
    await this.audit.mutate(OperationSource.system(),{action:'application.center.initialize',resourceType:'application',resourceId:CENTER_APP_ID},async tx=>{
      await lockAccess(tx)
      if(await tx.orm.public.Application.where({id:CENTER_APP_ID}).first())return false
      await createCenterApplication(tx);return true
    },undefined,result=>result)
  }
  async createApp(source:OperationSource,input:{name:string;url?:string|null;registrationPolicy?:Policy['registrationPolicy'];accessPolicy?:Policy['accessPolicy'];returnIdentities?:boolean;clientMode?:'public'|'confidential';channelPolicy?:ChannelPolicy}){
    const mode=input.clientMode??'confidential'
    if(mode!=='confidential')throw new AccessError('INVALID_CLIENT_MODE')
    const id=await this.ids.next(),name=nameOf(input.name),url=urlOf(input.url)
    const policy=policies({registrationPolicy:input.registrationPolicy??'closed',accessPolicy:input.accessPolicy??'auto'})
    const authConfig=configOf({returnIdentities:input.returnIdentities??false,channelPolicy:input.channelPolicy===undefined?defaultChannelPolicy():input.channelPolicy})
    return this.audit.mutate(source,{action:'application.create',resourceType:'application',resourceId:id},async tx=>{
      await lockAccess(tx)
      const now=new Date()
      const row=await tx.orm.public.Application.create({id,name,url,status:'active',...policy,authConfig,createdAt:now,updatedAt:now})
      await tx.orm.public.OidcClientConfig.create({appId:id,mode,redirectUris:[],secretCipher:new ProtocolSecrets().seal(randomBytes(32).toString('base64url'),'client:'+id),updatedAt:now})
      return appDto(row)
    })
  }
  async listApps(){return (await this.db.client.orm.public.Application.orderBy(r=>r.id.asc()).all()).filter(r=>!isDeletedApplication(r)).map(appDto)}
  async getApp(id:bigint,tx?:Transaction){serializeId(id);const r=await (tx??this.db.client).orm.public.Application.where({id}).first();if(!r||isDeletedApplication(r))throw new AccessError('NOT_FOUND');return appDto(r)}
  async updateApp(source:OperationSource,id:bigint,patch:Partial<Policy>&{name?:string;url?:string|null;status?:'active'|'disabled';returnIdentities?:boolean;channelPolicy?:ChannelPolicy}){
    await this.audit.mutate(source,{action:'application.update',resourceType:'application',resourceId:id},async tx=>{
      await lockAccess(tx);const row=await requireApp(tx,id,true)
      if(id===CENTER_APP_ID){
        if(Object.keys(patch).some(k=>!['channelPolicy','registrationPolicy'].includes(k)))throw new AccessError('FORBIDDEN')
        const policy=validateCenterChannelPolicy(patch.channelPolicy??readChannelPolicy(row.authConfig))
        const registrationPolicy=patch.registrationPolicy??row.registrationPolicy
        if(!['open','closed'].includes(registrationPolicy))throw new AccessError('INVALID_POLICY')
        if(JSON.stringify(readChannelPolicy(row.authConfig))===JSON.stringify(policy)&&row.registrationPolicy===registrationPolicy)return
        await tx.orm.public.Application.where({id}).update({registrationPolicy,authConfig:{returnIdentities:false,channelPolicy:policy},updatedAt:new Date()})
        // Do not revoke the administrator's own session while saving its login options.
        return
      }
      const status=patch.status??row.status
      if(!['active','disabled'].includes(status))throw new AccessError('INVALID_REQUEST')
      const authConfig=configOf({...storedConfig(row.authConfig),...(patch.returnIdentities===undefined?{}:{returnIdentities:patch.returnIdentities}),...(patch.channelPolicy===undefined?{}:{channelPolicy:patch.channelPolicy})})
      const policy=policies({registrationPolicy:patch.registrationPolicy??row.registrationPolicy as Policy['registrationPolicy'],accessPolicy:patch.accessPolicy??row.accessPolicy as Policy['accessPolicy']})
      if(row.accessPolicy==='auto'&&policy.accessPolicy!=='auto')await tx.execute(tx.raw.sql`DELETE FROM public.application_auto_grant WHERE app_id=${id}`.affectedCount().build())
      if((row.status==='active'&&status==='disabled')||JSON.stringify(readChannelPolicy(row.authConfig))!==JSON.stringify(authConfig.channelPolicy))await revokeApplicationRecords(tx,String(id))
      await tx.orm.public.Application.where({id}).update({name:patch.name===undefined?row.name:nameOf(patch.name),url:patch.url===undefined?row.url:urlOf(patch.url),status,...policy,authConfig,updatedAt:new Date()})
    })
  }
  async deleteApp(source:OperationSource,id:bigint,confirmName:unknown){
    await this.audit.mutate(source,{action:'application.delete',resourceType:'application',resourceId:id},async tx=>{
      await lockAccess(tx)
      const row=await requireApp(tx,id)
      if(typeof confirmName!=='string'||confirmName!==row.name)throw new AccessError('APP_DELETE_CONFIRMATION')
      if(row.status!=='disabled')throw new AccessError('DELETE_REQUIRES_DISABLED')
      const now=new Date()
      // Keep the row for historical foreign keys and audit attribution.
      // The tombstone is not a public status and cannot be edited or restored.
      await tx.orm.public.Application.where({id}).update({status:'disabled',registrationPolicy:'closed',accessPolicy:'authorized',url:null,authConfig:{deletedAt:now.toISOString()},updatedAt:now})
      await tx.execute(tx.raw.sql`DELETE FROM public.application_org_grant WHERE app_id=${id}`.affectedCount().build())
      await tx.execute(tx.raw.sql`DELETE FROM public.application_person_grant WHERE app_id=${id}`.affectedCount().build())
      await tx.execute(tx.raw.sql`DELETE FROM public.application_auto_grant WHERE app_id=${id}`.affectedCount().build())
      await tx.execute(tx.raw.sql`DELETE FROM public.application_api_grant WHERE app_id=${id}`.affectedCount().build())
      await tx.execute(tx.raw.sql`DELETE FROM public.application_field_grant WHERE app_id=${id}`.affectedCount().build())
      await tx.execute(tx.raw.sql`DELETE FROM public.application_auth_provider WHERE app_id=${id}`.affectedCount().build())
      await tx.execute(tx.raw.sql`DELETE FROM public.oidc_client_config WHERE app_id=${id}`.affectedCount().build())
      await revokeApplicationRecords(tx,String(id))
    })
  }
  async setOrgGrant(source:OperationSource,appId:bigint,organizationId:bigint,allowed:boolean){
    if(typeof allowed!=='boolean')throw new AccessError('INVALID_REQUEST')
    await this.audit.mutate(source,{action:'application.organization.grant',resourceType:'application',resourceId:appId,relatedResourceId:organizationId},async tx=>{
      await lockAccess(tx);await requireApp(tx,appId);await requireOrg(tx,organizationId)
      if(allowed)await tx.execute(tx.raw.sql`INSERT INTO public.application_org_grant(app_id,organization_id,created_at) VALUES (${appId},${organizationId},now()) ON CONFLICT DO NOTHING`.affectedCount().build())
      else await tx.execute(tx.raw.sql`DELETE FROM public.application_org_grant WHERE app_id=${appId} AND organization_id=${organizationId}`.affectedCount().build())
    })
  }
  async updateOrgGrants(source:OperationSource,appId:bigint,add:bigint[],remove:bigint[]){
    const combined=[...add,...remove]
    if(add.length>500||remove.length>500||new Set(combined).size!==combined.length)throw new AccessError('INVALID_REQUEST')
    for(const id of combined)serializeId(id)
    await this.audit.mutate(source,{action:'application.organization.grants.update',resourceType:'application',resourceId:appId,organizationGrantChanges:{add,remove}},async tx=>{
      // Match person deletion's lock order: organization topology before access.
      await tx.query(tx.raw.sql`SELECT 1 AS locked FROM pg_advisory_xact_lock(81012,1)`.returnsRow({locked:'pg/int4@1'}).build())
      await lockAccess(tx);await requireApp(tx,appId)
      const nodes=await tx.orm.public.Organization.all()
      const parents=new Map(nodes.map(n=>[n.id,n.parentId]))
      if(combined.some(id=>!parents.has(id)))throw new AccessError('NOT_FOUND')
      const existing=new Set((await tx.orm.public.ApplicationOrgGrant.where({appId}).all()).map(r=>r.organizationId))
      for(const id of remove)existing.delete(id)
      const desired=new Set([...existing,...add])
      const additions=add.filter(id=>{
        if(existing.has(id))return false
        const seen=new Set<bigint>([id])
        let parent=parents.get(id)
        while(parent!=null&&!seen.has(parent)){
          if(desired.has(parent))return false
          seen.add(parent);parent=parents.get(parent)
        }
        return true
      })
      if(remove.length)await tx.execute(tx.raw.sql`DELETE FROM public.application_org_grant WHERE app_id=${appId} AND organization_id IN (SELECT value::bigint FROM jsonb_array_elements_text(${JSON.stringify(remove.map(String))}::jsonb))`.affectedCount().build())
      if(additions.length)await tx.execute(tx.raw.sql`INSERT INTO public.application_org_grant(app_id,organization_id,created_at) SELECT ${appId},value::bigint,now() FROM jsonb_array_elements_text(${JSON.stringify(additions.map(String))}::jsonb) ON CONFLICT DO NOTHING`.affectedCount().build())
    })
  }
  async setPersonGrant(source:OperationSource,appId:bigint,personId:bigint,decision:'allow'|'deny'|'default'){
    if(!['allow','deny','default'].includes(decision))throw new AccessError('INVALID_REQUEST')
    await this.audit.mutate(source,{action:'application.person.grant',resourceType:'application',resourceId:appId,relatedResourceId:personId,decision},async tx=>{
      await lockAccess(tx);await requireApp(tx,appId);await requirePerson(tx,personId)
      if(decision==='default')await tx.execute(tx.raw.sql`DELETE FROM public.application_person_grant WHERE app_id=${appId} AND person_id=${personId}`.affectedCount().build())
      else await tx.execute(tx.raw.sql`INSERT INTO public.application_person_grant(app_id,person_id,decision,created_at,updated_at) VALUES (${appId},${personId},${decision},now(),now()) ON CONFLICT(app_id,person_id) DO UPDATE SET decision=excluded.decision,updated_at=now()`.affectedCount().build())
    })
  }
  async admission(accountId:bigint,appId:bigint,tx?:Transaction){
    // A pure admission check uses the same decision implementation as the
    // combined operation authorization; an absent app is not admitted.
    try{return (await this.operationDecision(appId,'',accountId,tx)).admitted}
    catch(error){if(error instanceof AccessError&&error.code==='NOT_FOUND')return false;throw error}
  }
  async channelPolicy(appId:bigint){
    serializeId(appId);const app=await this.db.client.orm.public.Application.where({id:appId}).first()
    if(!app||isDeletedApplication(app))throw new AccessError('NOT_FOUND')
    return channelState(this.db.client,app)
  }
  async canUseChannel(appId:bigint,channel:LoginChannel,operation:'login'|'registration'|'autoGrant'='login'){
    const app=await this.db.client.orm.public.Application.where({id:appId}).first()
    return !!app&&permitsChannel(this.db.client,app,channel,operation)
  }
  /** Only called from verified authentication paths; never from a user token or request flag. */
  async canAutoJoin(accountId:bigint,appId:bigint,method:AutoMethod,identity?:VerifiedIdentity,tx?:Transaction){
    const db=tx??this.db.client
    const app=await db.orm.public.Application.where({id:appId}).first()
    if(!app||app.status!=='active'||app.accessPolicy!=='auto'||isDeletedApplication(app))return false
    const person=await db.orm.public.Person.where({id:accountId}).first()
    if(person?.status!=='active')return false
    if((await db.orm.public.ApplicationPersonGrant.where({appId,personId:accountId}).first())?.decision==='deny')return false
    const links=await db.orm.public.ApplicationAuthProvider.where({appId}).all()
    if(!await permitsChannel(db,app,method,'autoGrant'))return false
    if(method==='password'||method==='sso')return true
    if(!identity)return false
    for(const link of links){
      const provider=await db.orm.public.AuthProvider.where({id:link.providerId}).first()
      if(provider?.enabled&&provider.kind===providerKind(method)&&authenticationRegistry.matches(provider.kind,provider.appId,identity))return true
    }
    return false
  }
  async admitVerified(accountId:bigint,appId:bigint,method:AutoMethod,identity?:VerifiedIdentity,registered=false){
    // Record auto membership even if an organization/manual allow already exists.
    // Explicit deny is never overwritten, and a manual-only policy never auto-enrolls.
    if(await this.canAutoJoin(accountId,appId,method,identity)&&!await this.db.client.orm.public.ApplicationAutoGrant.where({appId,personId:accountId}).first()){
      const source=OperationSource.fromVerifiedPrincipal({kind:'user',appId,accountId})
      await this.audit.mutate(source,{action:'application.auto.grant',resourceType:'application',resourceId:appId,relatedResourceId:accountId,authorizationSource:registered?'registration:'+method:method},async tx=>{
        await lockAccess(tx)
        if(!await this.canAutoJoin(accountId,appId,method,identity,tx))return false
        if(identity&&!(await tx.orm.public.LoginIdentity.where({accountId,...identityKey(identity)}).first()))return false
        if(await tx.orm.public.ApplicationAutoGrant.where({appId,personId:accountId}).first())return false
        await tx.orm.public.ApplicationAutoGrant.create({appId,personId:accountId,source:registered?'registration:'+method:method,createdAt:new Date()})
        return true
      },undefined,result=>result)
    }
    return this.admission(accountId,appId)
  }
  /** Administrative effective access view, using the same precedence as admission. */
  async applicationMembers(appId:bigint,page:number,size:number,filter:'all'|'registered'|'allowed'|'denied'='all'){
    return (await this.applicationMembersPage(appId,page,size,filter)).items
  }
  async applicationMembersPage(appId:bigint,page:number,size:number,filter:'all'|'registered'|'allowed'|'denied'='all'){
    await this.getApp(appId)
    const rows=await this.db.client.query(this.db.client.raw.sql`
      WITH RECURSIVE ancestors(person_id,org_id) AS (
        SELECT person_id,organization_id FROM public.active_person_organization
        UNION SELECT n.person_id,o.parent_id FROM ancestors n JOIN public.organization o ON o.id=n.org_id WHERE o.parent_id IS NOT NULL
      ), members AS (
        SELECT p.id::text AS "personId", COALESCE(CASE WHEN p.creation_method='registration' THEN p.created_app_id::text END,'') AS "registeredAppId", COALESCE(CASE WHEN p.creation_method='registration' THEN p.registration_method END,'') AS "registrationMethod",
          COALESCE(CASE WHEN p.creation_method='registration' THEN p.created_at::text END,'') AS "registeredAt", COALESCE(g.decision,'default') AS "manualDecision",
          COALESCE(ag.source,'') AS "autoSource", COALESCE(ag.created_at::text,'') AS "autoAt",
          COALESCE(CASE WHEN g.decision IS NOT NULL THEN g.updated_at
          WHEN app.access_policy='authenticated' THEN NULL
          WHEN app.access_policy IN ('authorized','auto') AND EXISTS(SELECT 1 FROM public.application_org_grant x JOIN ancestors n ON n.org_id=x.organization_id WHERE x.app_id=app.id AND n.person_id=p.id) THEN (SELECT min(x.created_at) FROM public.application_org_grant x JOIN ancestors n ON n.org_id=x.organization_id WHERE x.app_id=app.id AND n.person_id=p.id)
          WHEN app.access_policy='auto' THEN ag.created_at END::text,'') AS "grantAt",
          CASE WHEN p.status<>'active' OR app.status<>'active' THEN 'disabled'
          WHEN g.decision='deny' THEN 'denied' WHEN g.decision='allow' THEN 'allowed'
          WHEN app.access_policy='authenticated' THEN 'allowed'
          WHEN app.access_policy IN ('authorized','auto') AND EXISTS(SELECT 1 FROM public.application_org_grant x JOIN ancestors n ON n.org_id=x.organization_id WHERE x.app_id=app.id AND n.person_id=p.id) THEN 'allowed'
          WHEN app.access_policy='auto' AND ag.person_id IS NOT NULL THEN 'allowed' ELSE 'denied' END AS decision,
          CASE WHEN g.decision='deny' THEN 'manual_deny' WHEN g.decision='allow' THEN 'manual'
          WHEN app.access_policy='authenticated' THEN 'authenticated'
          WHEN app.access_policy IN ('authorized','auto') AND EXISTS(SELECT 1 FROM public.application_org_grant x JOIN ancestors n ON n.org_id=x.organization_id WHERE x.app_id=app.id AND n.person_id=p.id) THEN 'organization'
          WHEN app.access_policy='auto' AND ag.person_id IS NOT NULL THEN 'automatic' ELSE 'none' END AS source,
          (p.created_app_id=app.id OR g.person_id IS NOT NULL OR ag.person_id IS NOT NULL) AS related
        FROM public.person p CROSS JOIN public.application app
        LEFT JOIN public.application_person_grant g ON g.app_id=app.id AND g.person_id=p.id
        LEFT JOIN public.application_auto_grant ag ON ag.app_id=app.id AND ag.person_id=p.id WHERE app.id=${appId}
      ) , filtered AS (SELECT * FROM members WHERE (related OR source<>'none') AND (${filter}='all' OR (${filter}='registered' AND "registeredAppId"=${String(appId)}) OR (${filter}='allowed' AND decision='allowed') OR (${filter}='denied' AND decision<>'allowed'))
      ), page_rows AS (SELECT * FROM filtered ORDER BY "personId"::bigint LIMIT ${size} OFFSET ${(page-1)*size})
      SELECT COALESCE(p."personId",'') AS "personId",COALESCE(p."registeredAppId",'') AS "registeredAppId",
        COALESCE(p."registrationMethod",'') AS "registrationMethod",COALESCE(p."registeredAt",'') AS "registeredAt",
        COALESCE(p."manualDecision",'') AS "manualDecision",COALESCE(p."autoSource",'') AS "autoSource",
        COALESCE(p."autoAt",'') AS "autoAt",COALESCE(p."grantAt",'') AS "grantAt",
        COALESCE(p.decision,'') AS decision,COALESCE(p.source,'') AS source,totals.total::text AS total
      FROM (SELECT count(*) AS total FROM filtered) totals LEFT JOIN page_rows p ON true ORDER BY p."personId"::bigint
    `.returnsRow({personId:'pg/text@1',registeredAppId:'pg/text@1',registrationMethod:'pg/text@1',registeredAt:'pg/text@1',manualDecision:'pg/text@1',autoSource:'pg/text@1',autoAt:'pg/text@1',grantAt:'pg/text@1',decision:'pg/text@1',source:'pg/text@1',total:'pg/text@1'}).build())
    return {total:Number(rows[0]?.total??0),items:rows.filter(r=>r.personId).map(({total:_,...r})=>({...r,registeredAppId:r.registeredAppId||null,registrationMethod:r.registrationMethod||null,registeredAt:r.registeredAt?new Date(r.registeredAt).toISOString():null,autoSource:r.autoSource||null,autoAt:r.autoAt?new Date(r.autoAt).toISOString():null,grantAt:r.grantAt?new Date(r.grantAt).toISOString():null}))}
  }
  async personApplications(personId:bigint){
    const apps=(await this.listApps()).filter(app=>!app.system)
    const person=await this.db.client.orm.public.Person.where({id:personId}).first()
    if(!person)throw new AccessError('NOT_FOUND')
    const account=person
    const manual=await this.db.client.orm.public.ApplicationPersonGrant.where({personId}).all(),automatic=await this.db.client.orm.public.ApplicationAutoGrant.where({personId}).all()
    const rows=await this.db.client.query(this.db.client.raw.sql`
      WITH RECURSIVE ancestors(id) AS (SELECT organization_id FROM public.active_person_organization WHERE person_id=${personId}
      UNION SELECT o.parent_id FROM ancestors n JOIN public.organization o ON o.id=n.id WHERE o.parent_id IS NOT NULL)
      SELECT g.app_id::text AS id,min(g.created_at)::text AS at FROM public.application_org_grant g JOIN ancestors n ON n.id=g.organization_id GROUP BY g.app_id
    `.returnsRow({id:'pg/text@1',at:'pg/text@1'}).build())
    const orgs=new Map(rows.map(r=>[r.id,r.at]))
    return apps.map(app=>{
      const g=manual.find(r=>String(r.appId)===app.id),ag=automatic.find(r=>String(r.appId)===app.id)
      const source=g?.decision==='deny'?'manual_deny':g?.decision==='allow'?'manual':app.accessPolicy==='authenticated'?'authenticated':(app.accessPolicy==='authorized'||app.accessPolicy==='auto')&&orgs.has(app.id)?'organization':app.accessPolicy==='auto'&&ag?'automatic':'none'
      const decision=app.status!=='active'||person.status!=='active'?'disabled':source==='none'||source==='manual_deny'?'denied':'allowed'
      const grantAt=g?.updatedAt.toISOString()??(source==='organization'?new Date(orgs.get(app.id)!).toISOString():source==='automatic'?ag?.createdAt.toISOString()??null:null)
      return {appId:app.id,appName:app.name,source,decision,grantAt,manualDecision:g?.decision??'default',autoSource:ag?.source??null,autoAt:ag?.createdAt.toISOString()??null,registered:account?.createdAppId?.toString()===app.id}
    }).filter(r=>r.source!=='none'||r.autoSource||r.registered)
  }
  async setApiGrants(source:OperationSource,appId:bigint,codes:string[]){
    if(!Array.isArray(codes)||codes.some(c=>!OPERATIONS.some(o=>o===c))||new Set(codes).size!==codes.length)throw new AccessError('INVALID_OPERATION')
    await this.audit.mutate(source,{action:'application.api.grants',resourceType:'application',resourceId:appId},async tx=>{
      await lockAccess(tx);await requireApp(tx,appId)
      await tx.execute(tx.raw.sql`DELETE FROM public.application_api_grant WHERE app_id=${appId}`.affectedCount().build())
      for(const operationCode of codes)await tx.orm.public.ApplicationApiGrant.create({appId,operationCode,createdAt:new Date()})
    })
  }
  async setFieldGrants(source:OperationSource,appId:bigint,grants:{fieldId:bigint;canRead:boolean;canWrite:boolean}[],expectedGrants?:unknown,expectedFields?:unknown,guard?:(tx:Transaction)=>Promise<unknown>){
    if(!Array.isArray(grants)||new Set(grants.map(x=>serializeId(x.fieldId))).size!==grants.length||grants.some(x=>typeof x.canRead!=='boolean'||typeof x.canWrite!=='boolean'))throw new AccessError('INVALID_REQUEST')
    await this.audit.mutate(source,{action:'application.field.grants',resourceType:'application',resourceId:appId},async tx=>{
      await lockAccess(tx);await requireApp(tx,appId,true)
      await tx.query(tx.raw.sql`SELECT 1 AS locked FROM pg_advisory_xact_lock_shared(81012,2)`.returnsRow({locked:'pg/int4@1'}).build())
      await guard?.(tx)
      const currentFields=await tx.orm.public.PersonField.all()
      assertRevision(expectedFields,fieldRevision(currentFields))
      assertRevision(expectedGrants,grantRevision(await tx.orm.public.ApplicationFieldGrant.where({appId}).all()))
      const existingIds=new Set(currentFields.map(f=>f.id))
      for(const grant of grants)if(!existingIds.has(grant.fieldId))throw new AccessError('NOT_FOUND')
      await tx.execute(tx.raw.sql`DELETE FROM public.application_field_grant WHERE app_id=${appId}`.affectedCount().build())
      const now=new Date()
      for(const grant of grants)if(grant.canRead||grant.canWrite)await tx.orm.public.ApplicationFieldGrant.create({appId,fieldId:grant.fieldId,canRead:grant.canRead,canWrite:grant.canWrite,createdAt:now,updatedAt:now})
    })
  }
  async grants(appId:bigint,tx?:Transaction){
    const db=tx??this.db.client
    await this.getApp(appId,tx)
    return {operations:(await db.orm.public.ApplicationApiGrant.where({appId}).all()).map(r=>r.operationCode),
      fields:(await db.orm.public.ApplicationFieldGrant.where({appId}).all()).map(r=>({fieldId:String(r.fieldId),canRead:r.canRead,canWrite:r.canWrite})),
      organizations:(await db.orm.public.ApplicationOrgGrant.where({appId}).all()).map(r=>String(r.organizationId)),
      persons:(await db.orm.public.ApplicationPersonGrant.where({appId}).all()).map(r=>({personId:String(r.personId),decision:r.decision}))}
  }
  /** A live operation decision, with no configuration DTO or secret loading.
   * Admission is checked even for the already-authenticated user principal
   * inside the business transaction. */
  async operationDecision(appId:bigint,operation:string,accountId?:bigint,tx?:Transaction){
    serializeId(appId)
    const db=tx??this.db.client
    if(accountId!==undefined)serializeId(accountId)
    // User admission and API grant are evaluated from the same live
    // statement snapshot. This is the common admission policy: explicit
    // deny/allow precede the application policy.
    const rows=accountId===undefined
      ?await db.query(db.raw.sql`
        SELECT a.status, a.auth_config ? 'deletedAt' AS deleted,
          EXISTS(SELECT 1 FROM public.application_api_grant g WHERE g.app_id=a.id AND g.operation_code=${operation}) AS permitted,
          a.status='active' AS admitted
        FROM public.application a WHERE a.id=${appId}
      `.returnsRow({status:'pg/text@1',deleted:'pg/bool@1',permitted:'pg/bool@1',admitted:'pg/bool@1'}).build())
      :await db.query(db.raw.sql`
        WITH RECURSIVE member_nodes(id) AS (
          SELECT m.organization_id FROM public.active_person_organization m WHERE m.person_id=${accountId}
          UNION SELECT o.parent_id FROM public.organization o JOIN member_nodes n ON o.id=n.id WHERE o.parent_id IS NOT NULL
        )
        SELECT a.status,a.auth_config ? 'deletedAt' AS deleted,
          EXISTS(SELECT 1 FROM public.application_api_grant x WHERE x.app_id=a.id AND x.operation_code=${operation}) AS permitted,
          CASE WHEN p.id IS NULL OR p.status<>'active' OR a.status<>'active' THEN false
            WHEN g.decision='deny' THEN false
            WHEN g.decision='allow' THEN true
            WHEN a.access_policy='authenticated' THEN true
            WHEN a.access_policy IN ('authorized','auto') AND EXISTS(SELECT 1 FROM public.application_org_grant x JOIN member_nodes n ON n.id=x.organization_id WHERE x.app_id=a.id) THEN true
            WHEN a.access_policy='auto' AND EXISTS(SELECT 1 FROM public.application_auto_grant ag WHERE ag.app_id=a.id AND ag.person_id=p.id) THEN true
            ELSE false END AS admitted
        FROM public.application a LEFT JOIN public.person p ON p.id=${accountId}
        LEFT JOIN public.application_person_grant g ON g.app_id=a.id AND g.person_id=p.id
        WHERE a.id=${appId}
      `.returnsRow({status:'pg/text@1',deleted:'pg/bool@1',permitted:'pg/bool@1',admitted:'pg/bool@1'}).build())
    const row=rows[0]
    if(!row||row.deleted)throw new AccessError('NOT_FOUND')
    const app={id:serializeId(appId),status:row.status}
    const tokenAllowed=accountId===undefined||!requiresServiceToken(operation)
    return {app,admitted:row.admitted,permitted:tokenAllowed&&row.admitted&&row.permitted}
  }
  async requireOperation(appId:bigint,operation:string,accountId?:bigint,tx?:Transaction){
    const {app,permitted}=await this.operationDecision(appId,operation,accountId,tx)
    if(!permitted)throw new AccessError('FORBIDDEN')
    return app
  }
  async fieldCodes(appId:bigint,mode:'read'|'write',tx?:Transaction){
    const db=tx??this.db.client
    const rows=await db.query(db.raw.sql`SELECT f.code FROM public.application_field_grant g JOIN public.person_field f ON f.id=g.field_id JOIN public.application a ON a.id=g.app_id WHERE g.app_id=${appId} AND a.status='active' AND f.enabled AND CASE WHEN ${mode}='read' THEN g.can_read ELSE g.can_write END`.returnsRow({code:'pg/text@1'}).build())
    return new Set(rows.map(r=>r.code))
  }
  async requireWriteFields(appId:bigint,input:unknown,tx?:Transaction){
    this.assertWriteFields(input,await this.fieldCodes(appId,'write',tx))
  }
  assertWriteFields(input:unknown,codes:ReadonlySet<string>){
    if(!input||typeof input!=='object'||Array.isArray(input))throw new AccessError('INVALID_REQUEST')
    for(const [key,value] of Object.entries(input)){
      if(key==='extraFields'){
        if(!value||typeof value!=='object'||Array.isArray(value))throw new AccessError('INVALID_REQUEST')
        if(Object.keys(value).some(k=>!codes.has(k)))throw new AccessError('FORBIDDEN')
      }else if(!codes.has(key))throw new AccessError('FORBIDDEN')
    }
  }
  async fieldSnapshot(appId:bigint,tx:Transaction):Promise<{app:ReturnType<typeof appDto>;rules:readonly (FieldRule&{createdAt:Date;updatedAt:Date})[];allowed:Set<string>;readable:Set<string>;revision:string}>
  async fieldSnapshot(appId:bigint,tx:Transaction,lockedApp:{id:string;status:string},lockedRules?:readonly (FieldRule&{createdAt:Date;updatedAt:Date})[]):Promise<{app:{id:string;status:string};rules:readonly (FieldRule&{createdAt:Date;updatedAt:Date})[];allowed:Set<string>;readable:Set<string>;revision:string}>
  async fieldSnapshot(appId:bigint,tx:Transaction,lockedApp?:{id:string;status:string},lockedRules?:readonly (FieldRule&{createdAt:Date;updatedAt:Date})[]){
    type Rule=FieldRule&{createdAt:Date;updatedAt:Date}
    type Grant={fieldId:bigint;canRead:boolean;canWrite:boolean}
    let rules:readonly Rule[],grants:Grant[]
    if(lockedRules){
      rules=lockedRules
      grants=await tx.query(tx.raw.sql`SELECT field_id::text AS field_id,can_read,can_write FROM public.application_field_grant WHERE app_id=${appId}`.returnsRow({field_id:'pg/text@1',can_read:'pg/bool@1',can_write:'pg/bool@1'}).build()).then(rows=>rows.map(r=>({fieldId:BigInt(r.field_id),canRead:r.can_read,canWrite:r.can_write})))
    }else{
      // Every definition, including disabled ones, participates in revisions.
      const rows=await tx.query(tx.raw.sql`
        SELECT jsonb_build_object('id',f.id::text,'code',f.code,'name',f.name,'type',f.type,
          'required',f.required,'uniqueEnabled',f.unique_enabled,'enabled',f.enabled,'options',f.options,'sort',f.sort,
          'createdAt',f.created_at,'updatedAt',f.updated_at)::text AS rule,
          g.field_id IS NOT NULL AS granted,COALESCE(g.can_read,false) AS readable,COALESCE(g.can_write,false) AS writable
        FROM public.person_field f LEFT JOIN public.application_field_grant g ON g.field_id=f.id AND g.app_id=${appId}
        ORDER BY f.id
      `.returnsRow({rule:'pg/text@1',granted:'pg/bool@1',readable:'pg/bool@1',writable:'pg/bool@1'}).build())
      const parsed=rows.map(r=>{
        const data=JSON.parse(r.rule) as Omit<Rule,'id'|'createdAt'|'updatedAt'>&{id:string;createdAt:string;updatedAt:string}
        const rule:Rule={...data,id:BigInt(data.id),createdAt:new Date(data.createdAt),updatedAt:new Date(data.updatedAt)}
        return {...r,rule}
      })
      rules=parsed.map(r=>r.rule)
      grants=parsed.filter(r=>r.granted).map(r=>({fieldId:r.rule.id,canRead:r.readable,canWrite:r.writable}))
    }
    const app=lockedApp??await this.getApp(appId,tx)
    if(app.id!==String(appId))throw new AccessError('FORBIDDEN')
    const writable=new Set(grants.filter(g=>g.canWrite).map(g=>g.fieldId))
    const readableIds=new Set(grants.filter(g=>g.canRead).map(g=>g.fieldId))
    const allowed=new Set(rules.filter(f=>app.status==='active'&&f.enabled&&writable.has(f.id)).map(f=>f.code))
    const readable=new Set(rules.filter(f=>app.status==='active'&&f.enabled&&readableIds.has(f.id)).map(f=>f.code))
    return {app,rules,allowed,readable,revision:formRevision(fieldRevision(rules),grantRevision(grants))}
  }
  /** Projection is tied to a fresh locked profile, never an old caller DTO. */
  async projectPerson(appId:bigint,row:{personId:string}){
    return readFieldSnapshot(this.db.client,async tx=>{
      const person=(await readStoredProfiles(tx,1,1,[BigInt(row.personId)]))[0]
      if(!person)throw new AccessError('NOT_FOUND')
      const fields=await this.fieldSnapshot(appId,tx)
      return this.projectFields({personId:row.personId,...projectProfile(decodeProfile(person.row,person.extras,fields.rules,new PersonVault(),fields.readable))},fields.readable)
    })
  }
  projectFields(row:{personId:string;name:unknown;mobile:unknown;idCard:unknown;email:unknown;extraFields:unknown},codes:ReadonlySet<string>){
    const out:Record<string,unknown>={personId:row.personId}
    for(const key of ['name','mobile','idCard','email'] as const)if(codes.has(key))out[key]=row[key]
    const extras=Object.fromEntries(Object.entries(row.extraFields as Record<string,unknown>).filter(([key])=>codes.has(key)))
    if(Object.keys(extras).length)out.extraFields=extras
    return out
  }
  async setAdministrator(source:OperationSource,accountId:bigint,input:{kind:'super'|'normal';enabled:boolean;capabilities:string[];organizationIds:bigint[]}){
    serializeId(accountId)
    if(!['super','normal'].includes(input.kind)||typeof input.enabled!=='boolean'||!Array.isArray(input.capabilities)||input.capabilities.some(c=>!ADMIN_CAPABILITIES.some(x=>x===c))||!Array.isArray(input.organizationIds))throw new AccessError('INVALID_REQUEST')
    const capabilities=[...new Set(input.capabilities)],organizations=[...new Set(input.organizationIds)]
    await this.audit.mutate(source,{action:'administrator.set',resourceType:'account',resourceId:accountId},async tx=>{
      await lockAccess(tx)
      const account=await tx.orm.public.Person.where({id:accountId}).first()
      if(!account)throw new AccessError('NOT_FOUND')
      if(input.enabled&&account.status!=='active')throw new AccessError('PERSON_UNAVAILABLE')
      const existing=await tx.orm.public.Administrator.where({accountId}).first()
      if(existing?.kind==='super'&&existing.enabled&&(input.kind!=='super'||!input.enabled))throw new AccessError('SUPER_ADMIN_PROTECTED')
      for(const id of organizations)await requireOrg(tx,id)
      const now=new Date()
      if(existing)await tx.orm.public.Administrator.where({accountId}).update({kind:input.kind,enabled:input.enabled,capabilities,updatedAt:now})
      else await tx.orm.public.Administrator.create({accountId,kind:input.kind,enabled:input.enabled,capabilities,createdAt:now,updatedAt:now})
      await tx.execute(tx.raw.sql`DELETE FROM public.administrator_org WHERE account_id=${accountId}`.affectedCount().build())
      if(input.kind==='normal')for(const organizationId of organizations)await tx.orm.public.AdministratorOrg.create({accountId,organizationId,createdAt:now})
    })
  }
  async administrator(accountId:bigint,tx?:Transaction){
    const db=tx??this.db.client
    serializeId(accountId)
    const a=await db.orm.public.Person.where({id:accountId}).first()
    const row=await db.orm.public.Administrator.where({accountId}).first()
    if(!a||a.status!=='active'||!row?.enabled)return null
    return {personId:String(accountId),kind:row.kind,capabilities:row.capabilities,organizationIds:(await db.orm.public.AdministratorOrg.where({accountId}).all()).map(r=>String(r.organizationId))}
  }
  async requireAdministrator(accountId:bigint,capability?:string,target?:{organizationId?:bigint;personId?:bigint},tx?:Transaction){
    const db=tx??this.db.client
    const admin=await this.administrator(accountId,tx)
    if(!admin)throw new AccessError('FORBIDDEN')
    if(admin.kind==='super')return admin
    if(!capability||!Array.isArray(admin.capabilities)||!admin.capabilities.includes(capability)||!target||(!target.organizationId&&!target.personId))throw new AccessError('FORBIDDEN')
    const org=target.organizationId??0n,person=target.personId??0n
    const rows=await db.query(db.raw.sql`
      WITH RECURSIVE scope(id) AS (
        SELECT organization_id FROM public.administrator_org WHERE account_id=${accountId}
        UNION SELECT o.id FROM public.organization o JOIN scope s ON o.parent_id=s.id
      ) SELECT 1 AS allowed WHERE (${org}::bigint=0 OR EXISTS(SELECT 1 FROM scope WHERE id=${org}))
        AND (${person}::bigint=0 OR EXISTS(SELECT 1 FROM public.active_person_organization m JOIN scope s ON s.id=m.organization_id WHERE m.person_id=${person}))
    `.returnsRow({allowed:'pg/int4@1'}).build())
    if(!rows.length)throw new AccessError('FORBIDDEN')
    return admin
  }
  async listAdministrators(){const rows=await this.db.client.orm.public.Administrator.all(),scopes=await this.db.client.orm.public.AdministratorOrg.all();return rows.map(r=>({personId:String(r.accountId),kind:r.kind,enabled:r.enabled,capabilities:r.capabilities,organizationIds:scopes.filter(s=>s.accountId===r.accountId).map(s=>String(s.organizationId))}))}
  async sourceApplications(){return (await this.db.client.orm.public.Application.orderBy(r=>r.id.asc()).all()).map(r=>({id:String(r.id),name:r.name,deleted:isDeletedApplication(r)}))}
  async personSources(personId:bigint,includeAccount=true,tx?:Transaction){
    const db=tx??this.db.client
    const p=await db.orm.public.Person.where({id:personId}).first()
    if(!p)throw new AccessError('NOT_FOUND')
    const a=includeAccount&&p.creationMethod==='registration'?p:undefined
    const lookup=async(id:bigint|null|undefined)=>{
      if(!id)return null
      const app=await db.orm.public.Application.where({id}).first()
      return {id:String(id),name:app?.name??String(id),deleted:!!app&&isDeletedApplication(app)}
    }
    return {creationMethod:p.creationMethod,createdSource:await lookup(p.createdAppId),registeredSource:await lookup(a?.createdAppId),registrationMethod:a?.registrationMethod??null,registeredAt:a?.createdAt.toISOString()??null}
  }
  /** Batch immutable creation/registration provenance for an authorized page. */
  async personSourcesByIds(ids:readonly bigint[],includeAccount:boolean,tx:Transaction){
    if(!ids.length)return new Map<string,Awaited<ReturnType<AccessService['personSources']>>>()
    if(ids.length>100)throw new AccessError('INVALID_REQUEST')
    const rows=await tx.query(tx.raw.sql`
      SELECT jsonb_build_object('personId',p.id::text,'creationMethod',p.creation_method,
        'createdSource',CASE WHEN p.created_app_id IS NULL THEN NULL ELSE jsonb_build_object('id',p.created_app_id::text,'name',COALESCE(a.name,p.created_app_id::text),'deleted',COALESCE(a.auth_config?'deletedAt',false)) END,
        'registrationMethod',CASE WHEN ${includeAccount} AND p.creation_method='registration' THEN p.registration_method END,
        'registeredAt',CASE WHEN ${includeAccount} AND p.creation_method='registration' THEN p.created_at END)::text AS data
      FROM public.person p LEFT JOIN public.application a ON a.id=p.created_app_id
      WHERE p.id IN (SELECT value::bigint FROM jsonb_array_elements_text(${JSON.stringify(ids.map(String))}::jsonb))
    `.returnsRow({data:'pg/text@1'}).build())
    type Source=Awaited<ReturnType<AccessService['personSources']>>
    return new Map(rows.map(({data})=>{
      const {personId,...row}=JSON.parse(data) as Omit<Source,'registeredSource'>&{personId:string}
      const registeredAt=row.registeredAt?new Date(row.registeredAt).toISOString():null
      return [personId,{...row,registeredAt,registeredSource:registeredAt?row.createdSource:null}] as const
    }))
  }
  async auditLogsPage(page=1,size=20,filters:{resource?:string;result?:string;from?:string;to?:string;action?:string}={}){
    const {resource='',result='',from='',to='',action=''}=filters
    // A count and page from the same SQL snapshot, including an empty page.
    const rows=await this.db.client.query(this.db.client.raw.sql`
      WITH filtered AS (SELECT * FROM public.audit_log WHERE
        (${resource}='' OR resource_type=${resource})
        AND (${result}='' OR result=${result})
        AND (${action}='' OR strpos(lower(action),lower(${action}))>0)
        AND (${from}='' OR occurred_at>=NULLIF(${from},'')::timestamptz)
        AND (${to}='' OR occurred_at<NULLIF(${to},'')::timestamptz)
      ), page_rows AS (SELECT * FROM filtered ORDER BY id DESC LIMIT ${size} OFFSET ${(page-1)*size})
      SELECT COALESCE(p.id::text,'') AS id,COALESCE(p.app_id::text,'') AS "appId",
        COALESCE(p.actor_account_id::text,'') AS "actorAccountId",COALESCE(p.action,'') AS action,
        COALESCE(p.resource_type,'') AS "resourceType",COALESCE(p.resource_id::text,'') AS "resourceId",
        COALESCE(p.occurred_at::text,'') AS "occurredAt",COALESCE(p.result,'') AS result,
        COALESCE(p.detail::text,'{}') AS detail,totals.total::text AS total
      FROM (SELECT count(*) AS total FROM filtered) totals LEFT JOIN page_rows p ON true ORDER BY p.id DESC
    `.returnsRow({id:'pg/text@1',appId:'pg/text@1',actorAccountId:'pg/text@1',action:'pg/text@1',resourceType:'pg/text@1',resourceId:'pg/text@1',occurredAt:'pg/text@1',result:'pg/text@1',detail:'pg/text@1',total:'pg/text@1'}).build())
    return {total:Number(rows[0]?.total??0),items:rows.filter(r=>r.id).map(({total:_,...r})=>({...r,appId:r.appId||null,actorAccountId:r.actorAccountId||null,resourceId:r.resourceId||null,occurredAt:new Date(r.occurredAt).toISOString(),detail:JSON.parse(r.detail)}))}
  }

}
