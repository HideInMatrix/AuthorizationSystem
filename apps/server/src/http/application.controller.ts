import {assertRevision} from '#src/person/field-transaction'
import {OidcStorage} from '#src/oidc/storage'
import {Controller,Get,Post,Patch,Put,Delete,Headers,Body,Param,Query} from '@nestjs/common'
import {HttpAuthorization,pageNumber,relationFilter,only,personMutation} from '#src/http/http-authorization'
import {AccessService} from '#src/access/access.service'
import {PersonService} from '#src/person/person.service'
import {OrganizationService} from '#src/organization/organization.service'
import {AffiliationService} from '#src/affiliation/affiliation.service'
import {parseId} from '#src/common/id'
import {AccountService} from '#src/account/account.service'
import {ExternalLoginService,type ProviderKind} from '#src/oidc/external.service'
import {AccessError} from '#src/common/errors'
@Controller('v1')
export class ApplicationController{
  constructor(private readonly auth:HttpAuthorization,private readonly access:AccessService,private readonly persons:PersonService,private readonly org:OrganizationService,private readonly affiliation:AffiliationService,private readonly accounts:AccountService,private readonly external:ExternalLoginService,private readonly storage:OidcStorage){}
  @Post('auth/wecom/workbench/start')
  async startWorkbench(@Headers('authorization') h:string,@Body() input:unknown){
    const p=await this.auth.principal(h)
    if(p.kind!=='application')throw new AccessError('FORBIDDEN')
    const body=only(input,['redirectUri','nonce'])
    return this.auth.runtime.startWorkbench(p.appId,body.redirectUri,body.nonce)
  }
  @Post('persons')
  async create(@Headers('authorization') h:string,@Body() body:unknown){
    const c=await this.auth.application(h,'person.create')
    const input=personMutation(body)
    return this.persons.createOrMatch(c.source,input.body,async (tx,rules)=>{
      const app=await this.access.requireOperation(c.appId,'person.create',c.principal.kind==='user'?c.principal.accountId:undefined,tx)
      const fields=await this.access.fieldSnapshot(c.appId,tx,app,rules)
      this.auth.assertMatchingFields(input.body,fields)
      if(Object.hasOwn(input.body,'extraFields')||input.expectedFields!==undefined)assertRevision(input.expectedFields??null,fields.revision)
    })
  }
  @Get('persons')
  async list(@Headers('authorization') h:string,@Query() q:Record<string,unknown>){
    const c=await this.auth.application(h,'person.list')
    return this.persons.snapshot(async tx=>{
      const app=await this.access.requireOperation(c.appId,'person.list',c.principal.kind==='user'?c.principal.accountId:undefined,tx)
      const fields=await this.access.fieldSnapshot(c.appId,tx,app)
      const rows=await this.persons.list(pageNumber(q.page,1,1000000),pageNumber(q.pageSize,20,100),tx,fields.rules,fields.readable)
      return {items:rows.map(row=>({...this.access.projectFields(row,fields.readable),revision:row.revision,fieldRevision:fields.revision}))}
    })
  }
  @Get('persons/:id')
  async get(@Headers('authorization') h:string,@Param('id') id:string){
    const c=await this.auth.application(h,'person.read')
    return this.persons.snapshot(async tx=>{const app=await this.access.requireOperation(c.appId,'person.read',c.principal.kind==='user'?c.principal.accountId:undefined,tx);const fields=await this.access.fieldSnapshot(c.appId,tx,app),row=await this.persons.get(parseId(id),tx,fields.rules,fields.readable);return {...this.access.projectFields(row,fields.readable),revision:row.revision,fieldRevision:fields.revision}})
  }
  @Patch('persons/:id')
  async update(@Headers('authorization') h:string,@Param('id') id:string,@Body() body:unknown){
    const c=await this.auth.application(h,'person.update')
    const personId=parseId(id),input=personMutation(body)
    const dynamic=Object.hasOwn(input.body,'extraFields')
    // The guard and projection run in the same write transaction, with the
    // same field/grant snapshot. Dynamic patches require both revisions.
    let fields:Awaited<ReturnType<AccessService['fieldSnapshot']>>|undefined
    return this.persons.update(c.source,personId,input.body,tx=>this.storage.revokeInTransaction(tx,personId),async (tx,rules)=>{
      const app=await this.access.requireOperation(c.appId,'person.update',c.principal.kind==='user'?c.principal.accountId:undefined,tx)
      fields=await this.access.fieldSnapshot(c.appId,tx,app,rules)
      this.access.assertWriteFields(input.body,fields.allowed)
      if(dynamic||input.expectedFields!==undefined)assertRevision(input.expectedFields??null,fields.revision)
    },dynamic?input.expectedRevision??null:input.expectedRevision,undefined,async (row,tx)=>{
      // No policy mutation can interleave with this transaction.
      const snapshot=fields??await this.access.fieldSnapshot(c.appId,tx)
      return {...this.access.projectFields(row,snapshot.readable),revision:row.revision,fieldRevision:snapshot.revision}
    })
  }
  @Get('person-fields')
  async fields(@Headers('authorization') h:string){
    const c=await this.auth.application(h,'person.field.read')
    return this.persons.snapshot(async tx=>{const app=await this.access.requireOperation(c.appId,'person.field.read',c.principal.kind==='user'?c.principal.accountId:undefined,tx);const fields=await this.access.fieldSnapshot(c.appId,tx,app);return fields.rules.map(f=>({...f,id:String(f.id),createdAt:f.createdAt.toISOString(),updatedAt:f.updatedAt.toISOString(),builtIn:['name','mobile','idCard','email'].includes(f.code)})).filter(f=>f.enabled&&(fields.readable.has(f.code)||fields.allowed.has(f.code))).map(f=>({...f,canRead:fields.readable.has(f.code),canWrite:fields.allowed.has(f.code),fieldRevision:fields.revision}))})
  }
  @Get('organizations')
  async organizations(@Headers('authorization') h:string){await this.auth.application(h,'organization.list');return this.org.list()}
  @Get('organizations/:id')
  async organization(@Headers('authorization') h:string,@Param('id') id:string){await this.auth.application(h,'organization.read');return this.org.get(parseId(id))}
  // Only explicitly trusted server applications may attest the target person's
  // verified ownership. The external subject is always exchanged by the center.
  @Post('persons/:id/account/external')
  async registerKnownPerson(@Headers('authorization') h:string,@Param('id') id:string,@Body() input:unknown){
    const c=await this.auth.application(h,'account.register')
    if(c.principal.kind!=='application')throw new AccessError('FORBIDDEN')
    const body=only(input,['provider','code'])
    if(typeof body.code!=='string'||typeof body.provider!=='string')throw new AccessError('INVALID_REQUEST')
    if(!await this.access.canUseChannel(c.appId,body.provider as ProviderKind,'registration'))throw new AccessError('REGISTRATION_CLOSED')
    const stamp=await this.external.bindingStamp(c.appId,body.provider)
    const verified=await this.external.verify(c.appId,body.provider,body.code)
    const {account}=await this.accounts.resolveFederated(c.source,this.persons,{identity:verified,channel:body.provider,stamp},{knownPersonId:parseId(id)})
    await this.access.admitVerified(parseId(account.personId),c.appId,body.provider as ProviderKind,verified,true)
    return {...account,username:(await this.access.fieldCodes(c.appId,'read')).has('email')?account.username:null}
  }
  @Get('persons/:id/organizations')
  async memberships(@Headers('authorization') h:string,@Param('id') id:string){await this.auth.application(h,'membership.read');return this.org.memberships(parseId(id))}
  @Put('persons/:id/organizations/:org')
  async bind(@Headers('authorization') h:string,@Param('id') id:string,@Param('org') org:string){const c=await this.auth.application(h,'membership.add');await this.org.bind(c.source,parseId(id),parseId(org));return {ok:true}}
  @Delete('persons/:id/organizations/:org')
  async unbind(@Headers('authorization') h:string,@Param('id') id:string,@Param('org') org:string){const c=await this.auth.application(h,'membership.remove');await this.org.unbind(c.source,parseId(id),parseId(org));return {ok:true}}
  @Get('identity-types')
  async identityTypes(@Headers('authorization') h:string){await this.auth.application(h,'identity.type.read');return this.affiliation.listIdentityTypes()}
  @Get('persons/:id/identities')
  async identities(@Headers('authorization') h:string,@Param('id') id:string){await this.auth.application(h,'identity.read');return this.affiliation.identities(parseId(id))}
  @Put('persons/:id/identities/:type/:org')
  async addIdentity(@Headers('authorization') h:string,@Param('id') id:string,@Param('type') type:string,@Param('org') org:string){const c=await this.auth.application(h,'identity.add');await this.affiliation.addIdentity(c.source,parseId(id),parseId(type),parseId(org));return {ok:true}}
  @Delete('persons/:id/identities/:type/:org')
  async removeIdentity(@Headers('authorization') h:string,@Param('id') id:string,@Param('type') type:string,@Param('org') org:string){const c=await this.auth.application(h,'identity.remove');await this.affiliation.removeIdentity(c.source,parseId(id),parseId(type),parseId(org));return {ok:true}}
  @Get('relation-types')
  async relationTypes(@Headers('authorization') h:string){await this.auth.application(h,'relation.type.read');return this.affiliation.listRelationTypes()}
  @Get('persons/:id/relations')
  async relations(@Headers('authorization') h:string,@Param('id') id:string,@Query() query:Record<string,unknown>){await this.auth.application(h,'relation.read');return this.affiliation.relations(parseId(id),relationFilter(query))}
  @Post('persons/:id/relations')
  async addRelation(@Headers('authorization') h:string,@Param('id') id:string,@Body() input:unknown){
    const c=await this.auth.application(h,'relation.create'),body=only(input,['relationTypeId','relatedPersonId','direction'])
    return this.affiliation.addRelation(c.source,parseId(id),{relationTypeId:parseId(body.relationTypeId),relatedPersonId:parseId(body.relatedPersonId),direction:body.direction as 'in'|'out'})
  }
  @Delete('persons/:id/relations/:relation')
  async removeRelation(@Headers('authorization') h:string,@Param('id') id:string,@Param('relation') relation:string){const c=await this.auth.application(h,'relation.remove');await this.affiliation.removeRelation(c.source,parseId(id),parseId(relation));return {ok:true}}
}
