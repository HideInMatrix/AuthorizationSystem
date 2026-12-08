import {CENTER_APP_ID} from '#src/access/center-application'
import {OperationSource} from '#src/common/operation-source'
import {publicOrigins} from '#src/oidc/proxy'
import {Controller,Get,Post,Patch,Put,Delete,Headers,Body,Param,Query} from '@nestjs/common'
import {HttpAuthorization,pageNumber,relationFilter,only,ids,bodyObject,personMutation} from '#src/http/http-authorization'
import {AccessService,OPERATIONS,ADMIN_CAPABILITIES} from '#src/access/access.service'
import {AccessError} from '#src/common/errors'
import {AccountService} from '#src/account/account.service'
import {PersonService} from '#src/person/person.service'
import {registrationFieldStatus,registrationFieldPlan,isBase} from '#src/person/person-fields'
import {OrganizationService} from '#src/organization/organization.service'
import {AffiliationService} from '#src/affiliation/affiliation.service'
import {DatabaseService} from '#src/prisma/database.module'
import {OidcRegistry} from '#src/oidc/registry.service'
import {OidcStorage} from '#src/oidc/storage'
import {ExternalLoginService} from '#src/oidc/external.service'
import {parseId} from '#src/common/id'
import {authenticationRegistry} from '#src/authentication/registry'
import {REGISTRATION_METHODS,CREATION_METHODS,channelPolicyProfile} from '#src/access/channel-policy'

function registrationMethod(value:unknown){
  if(value===undefined)return ''
  if(typeof value!=='string'||!REGISTRATION_METHODS.includes(value))throw new AccessError('INVALID_REQUEST')
  return value
}
function creationMethod(value:unknown){
  if(value===undefined)return ''
  if(typeof value!=='string'||!CREATION_METHODS.includes(value))throw new AccessError('INVALID_REQUEST')
  return value
}
function registrationDate(value:unknown){
  if(value===undefined)return ''
  if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value))throw new AccessError('INVALID_REQUEST')
  const date=new Date(value+'T00:00:00.000Z')
  if(!Number.isFinite(date.getTime())||date.toISOString().slice(0,10)!==value)throw new AccessError('INVALID_REQUEST')
  return date.toISOString()
}
@Controller('v1/admin')
export class AdminController{
  constructor(private readonly auth:HttpAuthorization,private readonly access:AccessService,private readonly persons:PersonService,private readonly org:OrganizationService,private readonly affiliation:AffiliationService,private readonly accounts:AccountService,private readonly db:DatabaseService,private readonly registry:OidcRegistry,private readonly storage:OidcStorage,private readonly external:ExternalLoginService){}
  @Get('me')
  async me(@Headers('authorization') h:string){const c=await this.auth.adminIdentity(h);return {...c.admin,operations:OPERATIONS,availableCapabilities:ADMIN_CAPABILITIES}}
  @Get('organizations')
  async organizations(@Headers('authorization') h:string){
    const {admin}=await this.auth.adminIdentity(h),rows=await this.org.list()
    if(admin.kind==='super')return rows
    if(!Array.isArray(admin.capabilities)||!admin.capabilities.includes('organization.read'))throw new AccessError('FORBIDDEN')
    const allowed=new Set<string>()
    for(const root of admin.organizationIds)for(const id of await this.org.descendantIds(parseId(root)))allowed.add(id)
    return rows.filter(r=>allowed.has(r.id)).map(r=>({...r,parentId:r.parentId&&allowed.has(r.parentId)?r.parentId:null}))
  }
  @Post('organizations')
  async createOrg(@Headers('authorization') h:string,@Body() input:unknown){
    const body=only(input,['parentId','name']),parentId=parseId(body.parentId)
    const c=await this.auth.admin(h,'organization.write',{organizationId:parentId})
    return this.org.create(c.source,parentId,body.name as string)
  }
  @Patch('organizations/:id')
  async updateOrg(@Headers('authorization') h:string,@Param('id') id:string,@Body() input:unknown){
    const body=only(input,['name','parentId']),organizationId=parseId(id)
    const c=await this.auth.admin(h,'organization.write',{organizationId})
    const parentId=body.parentId===undefined?undefined:body.parentId===null?null:parseId(body.parentId)
    if(parentId!==undefined&&parentId!==null)await this.auth.admin(h,'organization.write',{organizationId:parentId})
    // Reparenting changes inherited scopes. Only super administrators may move nodes.
    if(parentId!==undefined)await this.auth.admin(h)
    return this.org.update(c.source,organizationId,{name:body.name as string|undefined,parentId})
  }
  @Delete('organizations/:id')
  async removeOrg(@Headers('authorization') h:string,@Param('id') id:string){const c=await this.auth.admin(h);await this.org.remove(c.source,parseId(id));return {ok:true}}
  @Get('persons')
  async listPersons(@Headers('authorization') h:string,@Query() q:Record<string,unknown>){
    const {principal}=await this.auth.adminIdentity(h),page=pageNumber(q.page,1,1000000),size=pageNumber(q.pageSize,20,100)
    return this.persons.snapshot(async tx=>{
    const admin=await this.access.administrator(principal.accountId,tx)
    if(!admin)throw new AccessError('FORBIDDEN')
    if(admin.kind!=='super'&&(!Array.isArray(admin.capabilities)||!admin.capabilities.includes('person.read')))throw new AccessError('FORBIDDEN')
    const accountId=principal.accountId,superAdmin=admin.kind==='super',includeAccount=superAdmin||(Array.isArray(admin.capabilities)&&admin.capabilities.includes('account.read'))
    const personId=q.personId===undefined?'':String(parseId(q.personId))
    const organizationId=q.organizationId===undefined?undefined:parseId(q.organizationId)
    if(organizationId!==undefined){
      await this.access.requireAdministrator(principal.accountId,'organization.read',{organizationId},tx)
      await this.access.requireAdministrator(principal.accountId,'person.read',{organizationId},tx)
    }
    const directOrg=organizationId===undefined?'':String(organizationId)
    const registeredApp=q.registeredAppId===undefined?'':String(parseId(q.registeredAppId))
    const createdApp=q.createdAppId===undefined?'':String(parseId(q.createdAppId))
    const method=registrationMethod(q.registrationMethod),creation=creationMethod(q.creationMethod)
    const status=typeof q.status==='string'?q.status:''
    if(status&&!['active','disabled'].includes(status))throw new AccessError('INVALID_REQUEST')
    const from=registrationDate(q.registeredFrom),to=registrationDate(q.registeredTo)
    if(!includeAccount&&(registeredApp||method||from||to))throw new AccessError('FORBIDDEN')
    const rows=await tx.query(tx.raw.sql`
      WITH RECURSIVE scope(id) AS (SELECT organization_id FROM public.administrator_org WHERE account_id=${accountId}
        UNION SELECT o.id FROM public.organization o JOIN scope s ON o.parent_id=s.id)
       , filtered AS (
      SELECT p.id FROM public.person p
      WHERE (${superAdmin} OR EXISTS(SELECT 1 FROM public.person_organization m JOIN scope s ON s.id=m.organization_id WHERE m.person_id=p.id))
      AND (${personId}='' OR p.id=NULLIF(${personId},'')::bigint)
      AND (${directOrg}='' OR EXISTS(SELECT 1 FROM public.person_organization m WHERE m.person_id=p.id AND m.organization_id=NULLIF(${directOrg},'')::bigint))
      AND (${registeredApp}='' OR (p.creation_method='registration' AND p.created_app_id::text=${registeredApp}))
      AND (${createdApp}='' OR p.created_app_id::text=${createdApp})
      AND (${method}='' OR (p.creation_method='registration' AND p.registration_method=${method}))
      AND (${creation}='' OR p.creation_method=${creation})
      AND (${status}='' OR p.status=${status})
      AND (${from}='' OR (p.creation_method='registration' AND p.created_at>=NULLIF(${from},'')::timestamptz))
      AND (${to}='' OR (p.creation_method='registration' AND p.created_at<NULLIF(${to},'')::timestamptz))
      ), page_rows AS (SELECT id FROM filtered ORDER BY id LIMIT ${size} OFFSET ${(page-1)*size})
      SELECT COALESCE(page_rows.id::text,'') AS id, totals.total::text AS total
      FROM (SELECT count(*) AS total FROM filtered) totals LEFT JOIN page_rows ON true ORDER BY page_rows.id
    `.returnsRow({id:'pg/text@1',total:'pg/text@1'}).build())
    const selected=rows.filter(r=>r.id).map(r=>parseId(r.id))
    const profiles=await this.persons.listByIds(selected,tx),sources=await this.access.personSourcesByIds(selected,includeAccount,tx)
    return {total:Number(rows[0]?.total??0),items:profiles.map(row=>({...row,...sources.get(row.personId)}))}
    })
  }
  @Get('persons/registration-fields')
  async personRegistrationFields(@Headers('authorization') h:string){
    const c=await this.auth.admin(h)
    return this.persons.snapshot(async tx=>{
      await this.access.requireAdministrator(c.principal.accountId,undefined,undefined,tx)
      const {rules,allowed,revision}=await this.access.fieldSnapshot(CENTER_APP_ID,tx)
      const plan=registrationFieldPlan(rules,allowed)
      return {...plan,fields:plan.fields.map(f=>({...f,id:String(f.id),builtIn:isBase(f.code),createdAt:f.createdAt.toISOString(),updatedAt:f.updatedAt.toISOString()})),revision}
    })
  }
  @Post('persons')
  async createPerson(@Headers('authorization') h:string,@Body() body:unknown){
    const c=await this.auth.admin(h)
    const {password,...profile}=bodyObject(body),input=personMutation(profile)
    if(typeof password!=='string'||typeof input.expectedFields!=='string')throw new AccessError('INVALID_REQUEST')
    const source=OperationSource.fromVerifiedPrincipal({kind:'administrator',accountId:c.principal.accountId,appId:CENTER_APP_ID})
    return this.accounts.registerPassword(source,this.persons,input.body,password,input.expectedFields,tx=>this.access.requireAdministrator(c.principal.accountId,undefined,undefined,tx))
  }
  @Get('persons/:id')
  async person(@Headers('authorization') h:string,@Param('id') id:string){const personId=parseId(id),c=await this.auth.admin(h,'person.read',{personId});return this.persons.snapshot(async tx=>{const admin=await this.access.requireAdministrator(c.principal.accountId,'person.read',{personId},tx);return {...await this.persons.get(personId,tx),...await this.access.personSources(personId,admin.kind==='super'||(Array.isArray(admin.capabilities)&&admin.capabilities.includes('account.read')),tx),fieldDefinitions:await this.persons.listFields(tx)}})}
  @Patch('persons/:id')
  async updatePerson(@Headers('authorization') h:string,@Param('id') id:string,@Body() body:unknown){const personId=parseId(id),c=await this.auth.admin(h,'person.write',{personId});const input=personMutation(body);if(typeof input.expectedFields!=='string'||typeof input.expectedRevision!=='string')throw new AccessError('INVALID_REQUEST');return this.persons.update(c.source,personId,input.body,tx=>this.storage.revokeInTransaction(tx,personId),tx=>this.access.requireAdministrator(c.principal.accountId,'person.write',{personId},tx),input.expectedRevision,input.expectedFields)}
  @Delete('persons/:id')
  async deletePerson(@Headers('authorization') h:string,@Param('id') id:string,@Body() input:unknown){
    const c=await this.auth.admin(h),personId=parseId(id),body=only(input,['confirmId'])
    await this.persons.remove(c.source,personId,body.confirmId,tx=>this.storage.revokeInTransaction(tx,personId))
    return {ok:true}
  }
  @Put('persons/:id/status')
  async personStatus(@Headers('authorization') h:string,@Param('id') id:string,@Body() input:unknown){
    const c=await this.auth.admin(h),personId=parseId(id),body=only(input,['status'])
    await this.accounts.setStatus(c.source,personId,body.status as 'active'|'disabled')
    if(body.status==='disabled')await this.storage.revoke(c.source,personId)
    return {ok:true}
  }
  @Get('persons/:id/organizations')
  async memberships(@Headers('authorization') h:string,@Param('id') id:string){
    const personId=parseId(id)
    const c=await this.auth.admin(h,'person.read',{personId})
    const all=await this.org.memberships(personId)
    if((await this.access.administrator(c.principal.accountId))?.kind==='super')return all
    const results:string[]=[]
    for(const organizationId of all)try{await this.access.requireAdministrator(c.principal.accountId,'organization.read',{organizationId:parseId(organizationId)});results.push(organizationId)}catch{/* Outside assigned scope */}
    return results
  }
  @Put('persons/:id/organizations/:org')
  async bind(@Headers('authorization') h:string,@Param('id') id:string,@Param('org') org:string){
    const personId=parseId(id),organizationId=parseId(org),c=await this.auth.admin(h,'membership.write',{personId,organizationId})
    await this.org.bind(c.source,personId,organizationId);return {ok:true}
  }
  @Delete('persons/:id/organizations/:org')
  async unbind(@Headers('authorization') h:string,@Param('id') id:string,@Param('org') org:string){
    const personId=parseId(id),organizationId=parseId(org),c=await this.auth.admin(h,'membership.write',{personId,organizationId})
    await this.org.unbind(c.source,personId,organizationId);return {ok:true}
  }
  @Get('person-fields')
  async fields(@Headers('authorization') h:string){await this.auth.adminIdentity(h);return this.persons.listFields()}
  @Post('person-fields')
  async createField(@Headers('authorization') h:string,@Body() input:Parameters<PersonService['createField']>[1]){
    const c=await this.auth.admin(h)
    only(input,['code','name','type','required','uniqueEnabled','enabled','options','sort'])
    return this.persons.createField(c.source,input,tx=>this.access.requireAdministrator(c.principal.accountId,undefined,undefined,tx))
  }
  @Patch('person-fields/:id')
  async updateField(@Headers('authorization') h:string,@Param('id') id:string,@Body() input:Parameters<PersonService['updateField']>[2]&{expectedUpdatedAt?:string}){
    const c=await this.auth.admin(h),{expectedUpdatedAt,...patch}=bodyObject(input);if(typeof expectedUpdatedAt!=='string')throw new AccessError('INVALID_REQUEST');return this.persons.updateField(c.source,parseId(id),patch as Parameters<PersonService['updateField']>[2],expectedUpdatedAt,tx=>this.access.requireAdministrator(c.principal.accountId,undefined,undefined,tx))
  }
  @Delete('person-fields/:id')
  async deleteField(@Headers('authorization') h:string,@Param('id') id:string,@Body() input:unknown){
    const c=await this.auth.admin(h),body=only(input,['confirmCode','expectedUpdatedAt'])
    return this.persons.deleteField(c.source,parseId(id),body.confirmCode,body.expectedUpdatedAt??null,tx=>this.access.requireAdministrator(c.principal.accountId,undefined,undefined,tx))
  }
  @Get('identity-types')
  async identityTypes(@Headers('authorization') h:string){await this.auth.adminIdentity(h);return this.affiliation.listIdentityTypes(true)}
  @Post('identity-types')
  async createIdentityType(@Headers('authorization') h:string,@Body() input:Parameters<AffiliationService['createIdentityType']>[1]){
    const c=await this.auth.admin(h);only(input,['code','name','enabled']);return this.affiliation.createIdentityType(c.source,input)
  }
  @Patch('identity-types/:id')
  async updateIdentityType(@Headers('authorization') h:string,@Param('id') id:string,@Body() input:Parameters<AffiliationService['updateIdentityType']>[2]){
    const c=await this.auth.admin(h);return this.affiliation.updateIdentityType(c.source,parseId(id),input)
  }
  @Get('persons/:id/identities')
  async identities(@Headers('authorization') h:string,@Param('id') id:string){const personId=parseId(id),c=await this.auth.admin(h,'person.read',{personId});const rows=await this.affiliation.identities(personId,true)
    if((await this.access.administrator(c.principal.accountId))?.kind==='super')return rows
    const visible=[]
    for(const row of rows)try{await this.access.requireAdministrator(c.principal.accountId,'organization.read',{organizationId:parseId(row.organizationId)});visible.push(row)}catch{/* Outside scope */}
    return visible}
  @Put('persons/:id/identities/:type/:org')
  async addIdentity(@Headers('authorization') h:string,@Param('id') id:string,@Param('type') type:string,@Param('org') org:string){
    const personId=parseId(id),organizationId=parseId(org),c=await this.auth.admin(h,'identity.write',{personId,organizationId});await this.affiliation.addIdentity(c.source,personId,parseId(type),organizationId);return {ok:true}
  }
  @Delete('persons/:id/identities/:type/:org')
  async removeIdentity(@Headers('authorization') h:string,@Param('id') id:string,@Param('type') type:string,@Param('org') org:string){
    const personId=parseId(id),organizationId=parseId(org),c=await this.auth.admin(h,'identity.write',{personId,organizationId});await this.affiliation.removeIdentity(c.source,personId,parseId(type),organizationId);return {ok:true}
  }
  @Get('relation-types')
  async relationTypes(@Headers('authorization') h:string){await this.auth.adminIdentity(h);return this.affiliation.listRelationTypes(true)}
  @Post('relation-types')
  async createRelationType(@Headers('authorization') h:string,@Body() input:Parameters<AffiliationService['createRelationType']>[1]){
    const c=await this.auth.admin(h);only(input,['code','forwardName','reverseName','enabled']);return this.affiliation.createRelationType(c.source,input)
  }
  @Patch('relation-types/:id')
  async updateRelationType(@Headers('authorization') h:string,@Param('id') id:string,@Body() input:Parameters<AffiliationService['updateRelationType']>[2]){
    const c=await this.auth.admin(h);return this.affiliation.updateRelationType(c.source,parseId(id),input)
  }
  @Get('persons/:id/relations')
  async relations(@Headers('authorization') h:string,@Param('id') id:string,@Query() q:Record<string,unknown>){
    const personId=parseId(id),c=await this.auth.admin(h,'person.read',{personId})
    only(q,['relationTypeId','direction','organizationId','page','pageSize'])
    const filter=relationFilter(q),admin=await this.access.administrator(c.principal.accountId)
    if(!admin)throw new AccessError('FORBIDDEN')
    if(admin.kind!=='super'&&filter.organizationId!==undefined)await this.access.requireAdministrator(c.principal.accountId,'organization.read',{organizationId:filter.organizationId})
    const options={...filter,includeDisabled:true,...(admin.kind==='normal'?{administratorAccountId:c.principal.accountId}:{})}
    return this.affiliation.relationsPage(personId,options)
  }
  @Post('persons/:id/relations')
  async addRelation(@Headers('authorization') h:string,@Param('id') id:string,@Body() input:unknown){
    const personId=parseId(id),body=only(input,['relationTypeId','relatedPersonId','direction']),relatedPersonId=parseId(body.relatedPersonId)
    const c=await this.auth.admin(h,'relation.write',{personId});await this.auth.admin(h,'relation.write',{personId:relatedPersonId})
    return this.affiliation.addRelation(c.source,personId,{relationTypeId:parseId(body.relationTypeId),relatedPersonId,direction:body.direction as 'in'|'out'})
  }
  @Delete('persons/:id/relations/:rel')
  async removeRelation(@Headers('authorization') h:string,@Param('id') id:string,@Param('rel') rel:string){
    const personId=parseId(id),relationId=parseId(rel),c=await this.auth.admin(h,'relation.write',{personId})
    const row=await this.db.client.orm.public.PersonRelation.where({id:relationId}).first()
    if(!row||(row.fromPersonId!==personId&&row.toPersonId!==personId))throw new AccessError('NOT_FOUND')
    await this.auth.admin(h,'relation.write',{personId:row.fromPersonId===personId?row.toPersonId:row.fromPersonId})
    await this.affiliation.removeRelation(c.source,personId,relationId);return {ok:true}
  }
  @Get('accounts')
  async accountsList(@Headers('authorization') h:string,@Query() q:Record<string,unknown>){
    await this.auth.admin(h)
    const page=pageNumber(q.page,1,1000000),size=pageNumber(q.pageSize,20,100),appId=q.registeredAppId===undefined?'':String(parseId(q.registeredAppId)),method=registrationMethod(q.registrationMethod),status=typeof q.status==='string'?q.status:'',from=registrationDate(q.registeredFrom),to=registrationDate(q.registeredTo)
    if(status&&!['active','disabled'].includes(status))throw new AccessError('INVALID_REQUEST')
    const creation=creationMethod(q.creationMethod)
    const rows=await this.db.client.query(this.db.client.raw.sql`
      WITH filtered AS (
        SELECT id FROM public.person WHERE (${appId}='' OR (creation_method='registration' AND created_app_id::text=${appId}))
        AND (${method}='' OR (creation_method='registration' AND registration_method=${method}))
        AND (${creation}='' OR creation_method=${creation})
        AND (${status}='' OR status=${status})
        AND (${from}='' OR (creation_method='registration' AND created_at>=NULLIF(${from},'')::timestamptz))
        AND (${to}='' OR (creation_method='registration' AND created_at<NULLIF(${to},'')::timestamptz))
      ), page_rows AS (SELECT id FROM filtered ORDER BY id LIMIT ${size} OFFSET ${(page-1)*size})
      SELECT COALESCE(page_rows.id::text,'') AS id,totals.total::text AS total
      FROM (SELECT count(*) AS total FROM filtered) totals LEFT JOIN page_rows ON true ORDER BY page_rows.id
    `.returnsRow({id:'pg/text@1',total:'pg/text@1'}).build())
    return {total:Number(rows[0]?.total??0),items:await Promise.all(rows.filter(r=>r.id).map(async r=>({...await this.accounts.get(parseId(r.id)),...await this.access.personSources(parseId(r.id))})))}
  }
  @Get('persons/:id/account')
  async personAccount(@Headers('authorization') h:string,@Param('id') id:string){const personId=parseId(id);await this.auth.admin(h,'account.read',{personId});return {...await this.accounts.get(personId),...await this.access.personSources(personId)}}
  @Put('accounts/:id/status')
  async accountStatus(@Headers('authorization') h:string,@Param('id') id:string,@Body() input:unknown){
    const c=await this.auth.admin(h),accountId=parseId(id),body=only(input,['status'])
    await this.accounts.setStatus(c.source,accountId,body.status as 'active'|'disabled')
    if(body.status==='disabled')await this.storage.revoke(c.source,accountId)
    return {ok:true}
  }
  @Put('accounts/:id/password')
  async password(@Headers('authorization') h:string,@Param('id') id:string,@Body() input:unknown){
    const c=await this.auth.admin(h),accountId=parseId(id),body=only(input,['username','password'])
    await this.accounts.setPassword(c.source,accountId,body.username as string,body.password as string)
    await this.storage.revoke(c.source,accountId)
    return {ok:true}
  }
  @Get('accounts/:id/identities')
  async logins(@Headers('authorization') h:string,@Param('id') id:string){await this.auth.admin(h);return this.accounts.identities(parseId(id))}
  @Delete('accounts/:id/identities/:login')
  async unbindLogin(@Headers('authorization') h:string,@Param('id') id:string,@Param('login') login:string){
    const c=await this.auth.admin(h),accountId=parseId(id),own=c.principal.accountId===accountId
    const session=own?await this.auth.runtime.currentSession(h).catch(()=>null):null
    const revoked=await this.accounts.unbind(c.source,accountId,parseId(login),tx=>this.storage.revokeAfterUnbind(tx,accountId,session?.sessionId))
    return {ok:true,reauthRequired:own&&revoked}
  }
  @Get('accounts/:id/sessions')
  async sessions(@Headers('authorization') h:string,@Param('id') id:string){
    await this.auth.adminIdentity(h)
    const accountId=parseId(id),account=await this.accounts.get(accountId)
    await this.auth.admin(h,'account.read',{personId:parseId(account.personId)})
    return this.storage.sessions(accountId)
  }
  @Post('accounts/:id/sessions/revoke')
  async revoke(@Headers('authorization') h:string,@Param('id') id:string,@Body() input:unknown){
    await this.auth.adminIdentity(h)
    const accountId=parseId(id),account=await this.accounts.get(accountId),c=await this.auth.admin(h,'session.revoke',{personId:parseId(account.personId)})
    const body=only(input,['sessionId'])
    return {revoked:await this.storage.revoke(c.source,accountId,body.sessionId as string|undefined)}
  }
  @Get('applications')
  async apps(@Headers('authorization') h:string){
    await this.auth.admin(h)
    const rows=await this.access.listApps(),result=[]
    // Bound parallelism: configuration summaries must never trigger unbounded DB work.
    for(let i=0;i<rows.length;i+=20)result.push(...await Promise.all(rows.slice(i,i+20).map(async app=>({...app,...await this.registry.displaySummary(app)}))))
    return result
  }
  @Get('registration-sources')
  async registrationSources(@Headers('authorization') h:string){await this.auth.admin(h);return this.access.sourceApplications()}
  @Get('applications/:id/members')
  async applicationMembers(@Headers('authorization') h:string,@Param('id') id:string,@Query() q:Record<string,unknown>){
    await this.auth.admin(h)
    const filter=q.filter??'all'
    if(typeof filter!=='string'||!['all','registered','allowed','denied'].includes(filter))throw new AccessError('INVALID_REQUEST')
    const result=await this.access.applicationMembersPage(parseId(id),pageNumber(q.page,1,1000000),pageNumber(q.pageSize,20,100),filter as 'all'|'registered'|'allowed'|'denied')
    return {total:result.total,items:await Promise.all(result.items.map(async r=>({...r,name:(await this.persons.get(parseId(r.personId))).name,...await this.access.personSources(parseId(r.personId))})))}
  }
  @Get('persons/:id/applications')
  async personApplications(@Headers('authorization') h:string,@Param('id') id:string){
    await this.auth.admin(h);return this.access.personApplications(parseId(id))
  }
  @Post('applications')
  async createApp(@Headers('authorization') h:string,@Body() input:Parameters<AccessService['createApp']>[1]){
    const c=await this.auth.admin(h);only(input,['name','url','registrationPolicy','accessPolicy','returnIdentities','clientMode','channelPolicy']);return this.access.createApp(c.source,input)
  }
  @Get('applications/:id')
  async app(@Headers('authorization') h:string,@Param('id') id:string){
    await this.auth.admin(h)
    const appId=parseId(id)
    const fieldState=await this.persons.snapshot(async tx=>({registrationFields:registrationFieldStatus(await this.persons.listFields(tx),await this.access.fieldCodes(appId,'write',tx)),grants:await this.access.grants(appId,tx)}));return {...await this.access.getApp(appId),oidc:await this.registry.get(appId),externalProviders:await this.external.list(appId),workbenchDirect:await this.registry.workbenchAuthorization(appId),channels:await this.access.channelPolicy(appId),...fieldState}
  }
  @Patch('applications/:id')
  async updateApp(@Headers('authorization') h:string,@Param('id') id:string,@Body() input:Parameters<AccessService['updateApp']>[2]){
    const c=await this.auth.admin(h);only(input,['name','url','status','registrationPolicy','accessPolicy','returnIdentities','channelPolicy']);await this.access.updateApp(c.source,parseId(id),input);return {ok:true}
  }
  @Delete('applications/:id')
  async deleteApp(@Headers('authorization') h:string,@Param('id') id:string,@Body() input:unknown){
    const c=await this.auth.admin(h),body=only(input,['confirmName'])
    await this.access.deleteApp(c.source,parseId(id),body.confirmName);return {ok:true}
  }
  @Put('applications/:id/oidc')
  async configureOidc(@Headers('authorization') h:string,@Param('id') id:string,@Body() input:Parameters<OidcRegistry['configure']>[2]){
    const c=await this.auth.admin(h);only(input,['mode','redirectUris']);return this.registry.configure(c.source,parseId(id),input)
  }
  @Post('applications/:id/secret')
  async revealApplicationSecret(@Headers('authorization') h:string,@Param('id') id:string){
    const c=await this.auth.admin(h);return this.registry.revealSecret(c.source,parseId(id))
  }
  @Post('applications/:id/secret/rotate')
  async rotateApplicationSecret(@Headers('authorization') h:string,@Param('id') id:string,@Body() input:unknown){
    const c=await this.auth.admin(h),body=only(input,['confirmName']);return this.registry.rotateSecret(c.source,parseId(id),body.confirmName)
  }
  @Get('authentication-capabilities')
  async authenticationCapabilities(@Headers('authorization') h:string){await this.auth.admin(h);return {secureIssuer:new URL(publicOrigins().issuer).protocol==='https:',providers:authenticationRegistry.descriptors(),channels:authenticationRegistry.channels(),policyProfiles:{business:channelPolicyProfile(),center:channelPolicyProfile(true)}}}
  @Get('auth-providers')
  async authProviders(@Headers('authorization') h:string){await this.auth.admin(h);return this.external.catalog()}
  @Post('auth-providers')
  async createAuthProvider(@Headers('authorization') h:string,@Body() input:Parameters<ExternalLoginService['create']>[1]){
    const c=await this.auth.admin(h);only(input,['name','kind','appId','agentId','unionScope','secret','options']);return this.external.create(c.source,input)
  }
  @Post('auth-providers/:id/secret')
  async revealAuthProviderSecret(@Headers('authorization') h:string,@Param('id') id:string){
    const c=await this.auth.admin(h)
    return this.external.revealSecret(c.source,parseId(id))
  }
  @Patch('auth-providers/:id')
  async updateAuthProvider(@Headers('authorization') h:string,@Param('id') id:string,@Body() input:unknown){
    const c=await this.auth.admin(h),body=only(input,['name','enabled','secret','kind','appId','agentId','unionScope','options','confirmReconfigure'])
    await this.external.update(c.source,parseId(id),body);return {ok:true}
  }
  @Delete('auth-providers/:id')
  async removeAuthProvider(@Headers('authorization') h:string,@Param('id') id:string){
    const c=await this.auth.admin(h);await this.external.remove(c.source,parseId(id));return {ok:true}
  }
  @Put('applications/:id/auth-providers/:provider')
  async associateAuthProvider(@Headers('authorization') h:string,@Param('id') id:string,@Param('provider') provider:string,@Body() input:unknown){
    const c=await this.auth.admin(h),body=only(input,['allowed'])
    await this.external.associate(c.source,parseId(id),parseId(provider),body.allowed as boolean);return {ok:true}
  }
  @Put('applications/:id/organization-grants')
  async updateOrgGrants(@Headers('authorization') h:string,@Param('id') id:string,@Body() input:unknown){
    const c=await this.auth.admin(h),body=only(input,['add','remove'])
    await this.access.updateOrgGrants(c.source,parseId(id),ids(body.add),ids(body.remove));return {ok:true}
  }
  @Put('applications/:id/organization-grants/:org')
  async orgGrant(@Headers('authorization') h:string,@Param('id') id:string,@Param('org') org:string,@Body() input:unknown){
    const c=await this.auth.admin(h),body=only(input,['allowed'])
    await this.access.setOrgGrant(c.source,parseId(id),parseId(org),body.allowed as boolean);return {ok:true}
  }
  @Put('applications/:id/person-grants/:person')
  async personGrant(@Headers('authorization') h:string,@Param('id') id:string,@Param('person') person:string,@Body() input:unknown){
    const c=await this.auth.admin(h),body=only(input,['decision'])
    await this.access.setPersonGrant(c.source,parseId(id),parseId(person),body.decision as 'allow'|'deny'|'default');return {ok:true}
  }
  @Put('applications/:id/api-grants')
  async apiGrants(@Headers('authorization') h:string,@Param('id') id:string,@Body() input:unknown){
    const c=await this.auth.admin(h),body=only(input,['operations']);await this.access.setApiGrants(c.source,parseId(id),body.operations as string[]);return {ok:true}
  }
  @Put('applications/:id/field-grants')
  async fieldGrants(@Headers('authorization') h:string,@Param('id') id:string,@Body() input:unknown){
    const c=await this.auth.admin(h),body=only(input,['fields','expectedGrants','expectedFields'])
    if(!Array.isArray(body.fields)||typeof body.expectedFields!=='string'||typeof body.expectedGrants!=='string')throw new AccessError('INVALID_REQUEST')
    await this.access.setFieldGrants(c.source,parseId(id),body.fields.map(x=>{const g=only(x,['fieldId','canRead','canWrite']);return {fieldId:parseId(g.fieldId),canRead:g.canRead as boolean,canWrite:g.canWrite as boolean}}),body.expectedGrants,body.expectedFields,tx=>this.access.requireAdministrator(c.principal.accountId,undefined,undefined,tx));return {ok:true}
  }
  @Get('administrators')
  async admins(@Headers('authorization') h:string){await this.auth.admin(h);return this.access.listAdministrators()}
  @Put('administrators/:id')
  async setAdmin(@Headers('authorization') h:string,@Param('id') id:string,@Body() input:unknown){
    const c=await this.auth.admin(h),body=only(input,['kind','enabled','capabilities','organizationIds'])
    await this.access.setAdministrator(c.source,parseId(id),{kind:body.kind as 'super'|'normal',enabled:body.enabled as boolean,capabilities:body.capabilities as string[],organizationIds:ids(body.organizationIds)});return {ok:true}
  }
  @Get('audit-logs')
  async logs(@Headers('authorization') h:string,@Query() q:Record<string,unknown>){
    await this.auth.admin(h)
    const page=pageNumber(q.page,1,1000000),size=pageNumber(q.pageSize,20,100)
    only(q,['page','pageSize','resource','result','action','from','to'])
    const filter=(value:unknown,max:number)=>{if(value===undefined)return '';if(typeof value!=='string'||value.length>max)throw new AccessError('INVALID_REQUEST');return value.trim()}
    const from=registrationDate(q.from),to=registrationDate(q.to)
    if(from&&to&&from>=to)throw new AccessError('INVALID_REQUEST')
    return this.access.auditLogsPage(page,size,{resource:filter(q.resource,100),result:filter(q.result,30),action:filter(q.action,100),from,to})
  }
}
