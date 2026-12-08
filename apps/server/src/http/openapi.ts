import {createRequire} from 'node:module'
import {readFileSync} from 'node:fs'
import {dirname,join} from 'node:path'
import type {IncomingMessage,ServerResponse} from 'node:http'
import {authenticationRegistry} from '#src/authentication/registry'
import {LOGIN_CHANNELS,REGISTRATION_METHODS,CREATION_METHODS} from '#src/access/channel-policy'
import {OPERATIONS,ADMIN_CAPABILITIES} from '#src/access/access.service'

type Schema=Record<string,unknown>
const str:Schema={type:'string'},bool:Schema={type:'boolean'},integer:Schema={type:'integer'},date:Schema={type:'string',format:'date-time'}
const id:Schema={type:'string',pattern:'^[1-9][0-9]{0,18}$',description:'正十进制 BIGINT 字符串，最大 9223372036854775807'}
const en=(...values:string[]):Schema=>({type:'string',enum:values})
const arr=(items:Schema):Schema=>({type:'array',items})
const nullable=(s:Schema):Schema=>({anyOf:[s,{type:'null'}]})
const ref=(name:string):Schema=>({$ref:'#/components/schemas/'+name})
const obj=(properties:Record<string,Schema>,required=Object.keys(properties),extra=false):Schema=>({type:'object',properties,required,additionalProperties:extra})
const optional=(properties:Record<string,Schema>)=>obj(properties,[])
const status=en('active','disabled'),name={type:'string',minLength:1,maxLength:200},code={type:'string',pattern:'^[a-zA-Z][a-zA-Z0-9_]{0,63}$'}
const password={type:'string',format:'password',minLength:12,maxLength:512,writeOnly:true}
const username={type:'string',maxLength:254,description:'规范邮箱或手机号登录名（号码归属需独立验证）'}
const provider=en(...authenticationRegistry.kinds())
const adapterOptions:Schema={type:'object',additionalProperties:str}
const channelDescriptor=obj({id:str,label:str,registration:bool,providerKind:nullable(str),browser:bool},['id','label','registration','providerKind','browser'])
const configField=obj({key:str,label:str,required:bool,secret:bool,pattern:str,maxLength:integer,help:str},['key','label','required'])
const adapterDescriptor=obj({kind:provider,label:str,fields:arr(configField),channels:arr(channelDescriptor),capabilities:obj({browser:bool,phone:bool})})
const dynamic:Schema={anyOf:[str,{type:'number'},bool,arr(str),{type:'null'}]}
const extra:Schema={type:'object',additionalProperties:dynamic}
const personFields={name:nullable(str),mobile:nullable(str),idCard:nullable(str),email:nullable({type:'string',format:'email'}),extraFields:extra}
const fieldMutable={name,type:en('text','number','date','datetime','single_select','multi_select','boolean'),required:bool,uniqueEnabled:bool,enabled:bool,options:nullable(arr(obj({code:str,name}))),sort:integer}
const {type:fieldType,...fieldPatch}=fieldMutable
const loginChannel=en(...LOGIN_CHANNELS),registrationChannel=en(...LOGIN_CHANNELS.filter(c=>authenticationRegistry.channel(c)?.registration))
const channelPolicy=obj({login:arr(loginChannel),registration:arr(registrationChannel),autoGrant:arr(loginChannel)})
const channelPolicyProfile=obj({allowedLogin:arr(loginChannel),requiredLogin:arr(loginChannel),operations:arr(en('login','registration','autoGrant')),defaultPolicy:channelPolicy})
const appMutable={name,url:nullable({type:'string',format:'uri'}),registrationPolicy:en('closed','open'),accessPolicy:en('authorized','authenticated','auto'),returnIdentities:bool,channelPolicy}
const grantField=obj({fieldId:id,canRead:bool,canWrite:bool})
const adminProps={personId:id,kind:en('super','normal'),capabilities:arr(en(...ADMIN_CAPABILITIES)),organizationIds:arr(id)}
const sourceApp=obj({id,name,deleted:bool})
const sourceFields={creationMethod:nullable(en(...CREATION_METHODS)),createdSource:nullable(sourceApp),registeredSource:nullable(sourceApp),registrationMethod:nullable(registrationChannel),registeredAt:nullable(date)}
const memberFields={personId:id,registeredAppId:nullable(id),registrationMethod:nullable(registrationChannel),registeredAt:nullable(date),manualDecision:en('default','allow','deny'),autoSource:nullable(str),autoAt:nullable(date),grantAt:nullable(date),decision:en('allowed','denied','disabled'),source:en('manual','manual_deny','authenticated','organization','automatic','none')}
const schemas:Record<string,Schema>={
  Error:obj({code:{type:'integer',minimum:400,maximum:599},msg:str,data:{type:'null'}}),
  Ok:obj({ok:{type:'boolean',const:true}}),
  PersonInput:{...optional({...personFields,expectedRevision:str,expectedFields:str}),dependentRequired:{extraFields:['expectedFields']}},
  PersonPatch:{...optional({...personFields,expectedRevision:str,expectedFields:str}),dependentRequired:{extraFields:['expectedFields','expectedRevision']}},
  PersonProjection:obj({personId:id,revision:str,fieldRevision:str,...personFields},['personId','revision','fieldRevision']),
  Person:obj({personId:id,revision:str,...personFields,status,createdAt:date,updatedAt:date}),
  PersonMatch:obj({personId:id,result:en('created','matched')}),
  Organization:obj({id,parentId:nullable(id),name,createdAt:date,updatedAt:date}),
  Field:obj({id,code,builtIn:bool,...fieldMutable,createdAt:date,updatedAt:date},['id','code','builtIn',...Object.keys(fieldMutable)]),
  AppField:obj({id,code,builtIn:bool,...fieldMutable,createdAt:date,updatedAt:date,canRead:bool,canWrite:bool,fieldRevision:str},['id','code','builtIn',...Object.keys(fieldMutable),'canRead','canWrite','fieldRevision']),
  IdentityType:obj({id,code,name,enabled:bool,createdAt:date,updatedAt:date}),
  RelationType:obj({id,code,forwardName:name,reverseName:name,enabled:bool,createdAt:date,updatedAt:date}),
  Identity:obj({identityTypeId:id,code,name,enabled:bool,organizationId:id,organizationName:name}),
  Relation:obj({relationId:id,relationTypeId:id,code,enabled:bool,relatedPersonId:id,direction:en('in','out'),relationName:str}),
  RelationMatch:obj({relationId:id,result:en('created','matched')}),
  RelationInput:obj({relationTypeId:id,relatedPersonId:id,direction:en('in','out')}),
  Account:obj({personId:id,username:nullable(str),hasPassword:bool,initialPassword:bool,status,createdAt:date,updatedAt:date}),
  LoginIdentity:obj({id,provider:str,namespace:str,createdAt:date}),
  Session:obj({id:str,createdAt:nullable(date),expiresAt:date,clients:arr(obj({clientId:str,name:nullable(str)}))}),
  Revoke:obj({revoked:integer}),
  Application:obj({id,system:bool,name,url:appMutable.url,status,registrationPolicy:appMutable.registrationPolicy,accessPolicy:appMutable.accessPolicy,updatedAt:date,authConfig:obj({returnIdentities:bool,channelPolicy})}),
  OidcConfig:obj({clientId:id,mode:en('public','confidential'),redirectUris:arr(str),hasSecret:bool}),
  OidcConfigured:obj({clientId:id,mode:en('public','confidential'),redirectUris:arr(str),clientSecret:nullable({type:'string',format:'password'})}),
  Grants:obj({operations:arr(en(...OPERATIONS)),fields:arr(grantField),organizations:arr(id),persons:arr(obj({personId:id,decision:en('allow','deny')}))}),
  ExternalProvider:obj({id,name,kind:provider,appId:str,agentId:nullable(str),unionScope:nullable(str),enabled:bool,options:adapterOptions}),
  Administrator:obj({...adminProps,enabled:bool}),
  Me:obj({...adminProps,operations:arr(en(...OPERATIONS)),availableCapabilities:arr(en(...ADMIN_CAPABILITIES))}),
  PersonalProfile:obj({...adminProps,kind:en('super','normal','personal'),operations:arr(en(...OPERATIONS)),availableCapabilities:arr(en(...ADMIN_CAPABILITIES)),name:nullable(str),account:ref('Account'),bindings:arr(ref('LoginIdentity'))}),
  Audit:obj({id,appId:nullable(id),actorAccountId:nullable(id),action:str,resourceType:str,resourceId:nullable(id),occurredAt:date,result:str,detail:{type:'object',additionalProperties:true}}),
}
schemas.AdminPerson=obj({...schemas.Person.properties as Record<string,Schema>,...sourceFields})
schemas.AdminPersonDetail=obj({...schemas.AdminPerson.properties as Record<string,Schema>,fieldDefinitions:arr(ref('Field'))})
schemas.AdminAccount=obj({...schemas.Account.properties as Record<string,Schema>,...sourceFields})
schemas.ApplicationListItem=obj({...schemas.Application.properties as Record<string,Schema>,protocols:arr(str),configurationReady:bool,clientMode:nullable(en('public','confidential'))})
schemas.ApplicationDetail=obj({...schemas.Application.properties as Record<string,Schema>,oidc:nullable(ref('OidcConfig')),externalProviders:arr(ref('ExternalProvider')),workbenchDirect:{type:'boolean',description:'允许业务应用直接发起企业微信工作台 OIDC 认证'},channels:obj({policy:channelPolicy,available:arr(loginChannel)}),registrationFields:obj({ready:bool,missingWriteFields:arr(obj({code,name})),loginFields:arr(obj({code:en('email','mobile'),name}))}),grants:ref('Grants')})
const paths:Record<string,Record<string,unknown>>={}
type Method='get'|'post'|'put'|'patch'|'delete'
const paging=[{name:'page',in:'query',schema:{type:'integer',minimum:1,maximum:1000000,default:1}},{name:'pageSize',in:'query',schema:{type:'integer',minimum:1,maximum:100,default:20}}]
const registrationQuery=[...paging,...['registeredAppId','status','registeredFrom','registeredTo'].map(name=>({name,in:'query',schema:str})),{name:'registrationMethod',in:'query',schema:en(...REGISTRATION_METHODS)},{name:'creationMethod',in:'query',schema:en(...CREATION_METHODS)}]
const relQuery=[...paging,...['relationTypeId','organizationId'].map(name=>({name,in:'query',schema:id})),{name:'direction',in:'query',schema:en('in','out')}]
const resultVO=(data:Schema)=>obj({code:{type:'integer',const:0},msg:str,data})
const businessResponse=(data:Schema)=>({description:'HTTP 200；code=0 成功，code=原 HTTP 错误状态码时失败，msg 为后端说明。',content:{'application/json':{schema:{oneOf:[resultVO(data),ref('Error')]}}}})
function route(method:Method,path:string,operationId:string,summary:string,result:Schema,body?:Schema,query:unknown[]=[],permission?:string){
  const tag=path.startsWith('/v1/admin/')?'管理员':path.startsWith('/v1/me/')?'个人账号':'应用接口'
  const params=[...Array.from(path.matchAll(/\{([^}]+)\}/g),m=>({name:m[1],in:'path',required:true,schema:m[1]==='kind'?provider:id})),...query]
  const json=(schema:Schema)=>({'application/json':{schema}})
  const responses={200:businessResponse(result)}
  ;(paths[path]??={})[method]={operationId,summary,tags:[tag],description:permission??(tag==='管理员'?'仅管理员令牌；依据功能及组织范围校验，部分全局操作仅超级管理员。':'仅用户令牌，应用凭证不得调用个人会话接口。'),security:[{bearerAuth:[]}],parameters:params,...(body?{requestBody:{required:true,content:json(body)}}:{}),responses}
}
const ok=ref('Ok'),person=ref('Person'),project=ref('PersonProjection'),org=ref('Organization'),identity=ref('Identity'),relation=ref('Relation'),account=ref('Account')
const input=ref('PersonInput'),match=ref('PersonMatch'),relationInput=ref('RelationInput')
const list=(s:Schema)=>obj({items:arr(s)})
const totalList=(s:Schema)=>obj({items:arr(s),total:{type:'integer',minimum:0}})
function app(method:Method,path:string,operation:string,summary:string,result:Schema,body?:Schema,query:unknown[]=[]){
 route(method,'/v1'+path,'app_'+operation.replaceAll('.','_'),summary,result,body,query,'应用操作授权：'+operation+'；用户令牌还须满足应用准入。人员字段按配置过滤。')
}
app('post','/persons','person.create','创建或匹配人员',match,input)
app('get','/persons','person.list','人员列表',list(project),undefined,paging)
app('get','/persons/{id}','person.read','人员详情',project)
app('patch','/persons/{id}','person.update','修改人员',project,ref('PersonPatch'))
app('get','/person-fields','person.field.read','字段配置',arr(ref('AppField')))
app('get','/organizations','organization.list','组织列表',arr(org))
app('get','/organizations/{id}','organization.read','组织详情',org)
app('post','/persons/{id}/account/external','account.register','受信应用为已独立核验人员建立账号',account,obj({provider,code:{type:'string',writeOnly:true}}))
app('get','/persons/{id}/organizations','membership.read','组织归属',arr(id))
app('put','/persons/{id}/organizations/{org}','membership.add','绑定归属',ok)
app('delete','/persons/{id}/organizations/{org}','membership.remove','解除归属',ok)
app('get','/identity-types','identity.type.read','身份类型',arr(ref('IdentityType')))
app('get','/persons/{id}/identities','identity.read','人员身份',arr(identity))
app('put','/persons/{id}/identities/{type}/{org}','identity.add','绑定身份',ok)
app('delete','/persons/{id}/identities/{type}/{org}','identity.remove','移除身份',ok)
app('get','/relation-types','relation.type.read','关系类型',arr(ref('RelationType')))
app('get','/persons/{id}/relations','relation.read','人员关系',arr(relation),undefined,relQuery)
app('post','/persons/{id}/relations','relation.create','建立关系',ref('RelationMatch'),relationInput)
app('delete','/persons/{id}/relations/{relation}','relation.remove','移除关系',ok)
function admin(method:Method,path:string,op:string,summary:string,result:Schema,body?:Schema,query:unknown[]=[]){route(method,'/v1/admin'+path,'admin_'+op,summary,result,body,query)}
admin('get','/me','me','当前管理员',ref('Me'))
admin('get','/organizations','organizations','组织树',arr(org))
admin('post','/organizations','createOrg','创建下级组织',org,obj({parentId:id,name}))
admin('patch','/organizations/{id}','updateOrg','修改组织',org,optional({name,parentId:nullable(id)}))
admin('delete','/organizations/{id}','removeOrg','删除组织',ok)
admin('get','/persons','persons','人员列表',totalList(ref('AdminPerson')),undefined,[...registrationQuery,{name:'createdAppId',in:'query',schema:id},{name:'personId',in:'query',schema:id},{name:'organizationId',in:'query',schema:id}])
admin('post','/persons','createPerson','创建或匹配人员',match,obj({...personFields,expectedFields:str},['expectedFields']))
admin('get','/persons/{id}','person','人员详情',ref('AdminPersonDetail'))
admin('patch','/persons/{id}','updatePerson','修改人员',person,obj({...personFields,expectedFields:str,expectedRevision:str},['expectedFields','expectedRevision']))
admin('delete','/persons/{id}','deletePerson','永久删除已停用人员及其登录、授权和关系',ok,obj({confirmId:id}))
admin('put','/persons/{id}/status','personStatus','人员状态',ok,obj({status}))
admin('get','/persons/{id}/organizations','memberships','人员归属',arr(id))
admin('put','/persons/{id}/organizations/{org}','bind','绑定归属',ok)
admin('delete','/persons/{id}/organizations/{org}','unbind','解除归属',ok)
admin('get','/person-fields','fields','人员字段',arr(ref('Field')))
admin('post','/person-fields','createField','新建字段',ref('Field'),obj({code,...fieldMutable},['code','name','type']))
admin('patch','/person-fields/{id}','updateField','修改字段',ref('Field'),obj({...fieldPatch,expectedUpdatedAt:date},['expectedUpdatedAt']))
admin('delete','/person-fields/{id}','deleteField','永久删除自定义人员字段及关联数据',obj({ok:bool,affectedPersons:integer}),obj({confirmCode:code,expectedUpdatedAt:date}))
admin('get','/identity-types','identityTypes','身份类型',arr(ref('IdentityType')))
admin('post','/identity-types','createIdentityType','新建身份类型',ref('IdentityType'),obj({code,name,enabled:bool},['code','name']))
admin('patch','/identity-types/{id}','updateIdentityType','修改身份类型',ref('IdentityType'),optional({name,enabled:bool}))
admin('get','/persons/{id}/identities','identities','人员身份',arr(identity))
admin('put','/persons/{id}/identities/{type}/{org}','addIdentity','绑定身份',ok)
admin('delete','/persons/{id}/identities/{type}/{org}','removeIdentity','移除身份',ok)
admin('get','/relation-types','relationTypes','关系类型',arr(ref('RelationType')))
admin('post','/relation-types','createRelationType','新建关系类型',ref('RelationType'),obj({code,forwardName:name,reverseName:name,enabled:bool},['code','forwardName','reverseName']))
admin('patch','/relation-types/{id}','updateRelationType','修改关系类型',ref('RelationType'),optional({forwardName:name,reverseName:name,enabled:bool}))
admin('get','/persons/{id}/relations','relations','人员关系',totalList(relation),undefined,relQuery)
admin('post','/persons/{id}/relations','addRelation','建立关系',ref('RelationMatch'),relationInput)
admin('delete','/persons/{id}/relations/{rel}','removeRelation','移除关系',ok)
admin('get','/registration-settings','registrationSettings','读取全局初始密码配置状态',obj({configured:bool,updatedAt:nullable(date)}))
admin('put','/registration-settings','setRegistrationSettings','设置或清除新注册初始密码（仅超级管理员）',ok,obj({defaultPassword:nullable(password)}))
admin('get','/accounts','accounts','账号列表',totalList(ref('AdminAccount')),undefined,registrationQuery)
admin('get','/persons/{id}/account','personAccount','人员登录信息',ref('AdminAccount'))
admin('post','/persons/{id}/account','createAccount','为现有人员配置初始登录凭证',account,obj({username,password}))
admin('put','/accounts/{id}/status','accountStatus','账号状态',ok,obj({status}))
admin('put','/accounts/{id}/password','password','重置密码',ok,obj({username,password}))
admin('get','/accounts/{id}/identities','logins','登录身份',arr(ref('LoginIdentity')))
admin('delete','/accounts/{id}/identities/{login}','unbindLogin','解绑登录身份并撤销相关会话',obj({ok:bool,reauthRequired:bool}))
admin('get','/accounts/{id}/sessions','sessions','账号会话',arr(ref('Session')))
admin('post','/accounts/{id}/sessions/revoke','revoke','强制下线',ref('Revoke'),optional({sessionId:str}))
admin('get','/applications','apps','应用列表及协议配置摘要',arr(ref('ApplicationListItem')))
admin('get','/registration-sources','registrationSources','历史来源应用列表',arr(sourceApp))
admin('get','/applications/{id}/members','applicationMembers','应用授权人员及注册来源',totalList(obj({...memberFields,name:nullable(str),...sourceFields})),undefined,[...paging,{name:'filter',in:'query',schema:en('all','registered','allowed','denied')}])
admin('get','/persons/{id}/applications','personApplications','人员应用授权关系',arr(obj({appId:id,appName:str,source:memberFields.source,decision:memberFields.decision,manualDecision:memberFields.manualDecision,autoSource:nullable(str),autoAt:nullable(date),grantAt:nullable(date),registered:bool})))
admin('post','/applications','createApp','登记应用',ref('Application'),obj({...appMutable,clientMode:en('public','confidential')},['name']))
admin('get','/applications/{id}','app','应用详情',ref('ApplicationDetail'))
admin('patch','/applications/{id}','updateApp','修改应用',ok,optional({...appMutable,status}))
admin('delete','/applications/{id}','deleteApp','永久逻辑删除已停用应用并撤销凭证',ok,obj({confirmName:name}))
admin('put','/applications/{id}/oidc','configureOidc','保存协议配置（保留已有密钥）',ref('OidcConfigured'),obj({mode:en('public','confidential'),redirectUris:arr({type:'string',format:'uri'})}))
admin('get','/authentication-capabilities','authenticationCapabilities','已注册适配器的公开配置元数据与渠道能力',obj({secureIssuer:bool,providers:arr(adapterDescriptor),channels:arr(channelDescriptor),policyProfiles:obj({business:channelPolicyProfile,center:channelPolicyProfile})}))
admin('get','/auth-providers','authProviders','全局登录提供方列表',arr(obj({...schemas.ExternalProvider.properties as Record<string,Schema>,applicationIds:arr(id)})))
admin('post','/applications/{id}/secret','revealApplicationSecret','查看应用密钥',obj({secret:{type:'string',format:'password',readOnly:true}}))
admin('post','/applications/{id}/secret/rotate','rotateApplicationSecret','重新生成应用密钥',obj({secret:{type:'string',format:'password',readOnly:true}}),obj({confirmName:name}))
admin('post','/auth-providers','createAuthProvider','创建登录提供方',ref('ExternalProvider'),obj({name,kind:provider,appId:str,agentId:nullable(str),unionScope:nullable(str),options:{...adapterOptions,writeOnly:true},secret:{type:'string',writeOnly:true}},['name','kind','appId','secret']))
route('post','/v1/admin/auth-providers/{id}/secret','revealAuthProviderSecret','查看平台 Secret',obj({secret:{type:'string',format:'password',readOnly:true}}),undefined,[],'仅超级管理员；主动查看时解密并记录审计，响应禁止缓存。')
admin('patch','/auth-providers/{id}','updateAuthProvider','修改登录提供方配置（平台标识变更须确认）',ok,optional({name,enabled:bool,kind:provider,appId:str,agentId:nullable(str),unionScope:nullable(str),options:{...adapterOptions,writeOnly:true},confirmReconfigure:bool,secret:{type:'string',writeOnly:true}}))
admin('delete','/auth-providers/{id}','removeAuthProvider','删除已停用且未被应用关联的提供方',ok)
admin('put','/applications/{id}/auth-providers/{provider}','associateAuthProvider','关联或解除全局登录提供方',ok,obj({allowed:bool}))
admin('put','/applications/{id}/organization-grants','updateOrgGrants','批量调整组织直接准入授权',ok,obj({add:{...arr(id),maxItems:500,uniqueItems:true},remove:{...arr(id),maxItems:500,uniqueItems:true}}))
admin('put','/applications/{id}/organization-grants/{org}','orgGrant','组织准入',ok,obj({allowed:bool}))
admin('put','/applications/{id}/person-grants/{person}','personGrant','个人准入',ok,obj({decision:en('allow','deny','default')}))
admin('put','/applications/{id}/api-grants','apiGrants','覆盖接口授权',ok,obj({operations:arr(en(...OPERATIONS))}))
admin('put','/applications/{id}/field-grants','fieldGrants','覆盖字段授权',ok,obj({fields:arr(grantField),expectedFields:str,expectedGrants:str}))
admin('get','/administrators','admins','管理员列表',arr(ref('Administrator')))
admin('put','/administrators/{id}','setAdmin','配置管理员',ok,obj({kind:adminProps.kind,enabled:bool,capabilities:adminProps.capabilities,organizationIds:adminProps.organizationIds}))
admin('get','/audit-logs','logs','审计日志',totalList(ref('Audit')),undefined,[...paging,...['resource','result','action','from','to'].map(name=>({name,in:'query',schema:str}))])
route('post','/v1/auth/wecom/workbench/start','wecom_workbench_start','企业微信工作台免登授权地址',obj({authorizationUrl:{type:'string',format:'uri'},state:str,expiresIn:integer}),obj({redirectUri:{type:'string',format:'uri'},nonce:{type:'string',pattern:'^[A-Za-z0-9_-]{16,128}$'}}),[],'仅机密应用的 Client Credentials 访问令牌；redirectUri 必须精确登记且 HTTPS。第三方后端保存 state 和 nonce 并绑定浏览器会话，回调后使用 wecom-workbench-code 扩展授权交换令牌。')
route('get','/v1/me/profile','self_profile','个人中心身份、管理权限及自己的账号信息',ref('PersonalProfile'))
route('get','/v1/me/person-fields','self_person_fields','本人可读人员字段及值',arr(obj({id,code,name,type:fieldType,options:fieldMutable.options,value:dynamic})),undefined,[],'仅中心个人或管理员会话；姓名及内置应用已授予读取权限的启用字段。')
route('get','/v1/me/identities','self_identities','本人第三方身份及可绑定提供方',obj({secure:bool,bindings:arr(ref('LoginIdentity')),providers:arr(obj({id,name,label:str,bound:bool}))}))
route('post','/v1/me/identities/start','self_identity_start','发起本人第三方身份验证',obj({authorizationUrl:{type:'string',format:'uri'},verifier:str,expiresIn:integer}),obj({providerId:id}))
route('post','/v1/me/identities/finish','self_identity_finish','确认绑定已验证第三方身份',ok,obj({ticket:str,verifier:str}))
route('delete','/v1/me/identities/{id}','self_identity_unbind','解除本人第三方身份',obj({ok:bool,reauthRequired:bool}))
route('get','/v1/me/sessions','self_sessions','个人会话',arr(ref('Session')))
route('post','/v1/me/sessions/revoke','self_revoke','撤销会话',ref('Revoke'),optional({sessionId:str}))
route('post','/v1/me/logout','self_logout','退出当前会话',ref('Revoke'))
route('post','/v1/me/password','self_password','修改密码',ok,obj({oldPassword:{type:'string',format:'password',writeOnly:true},newPassword:password}))
paths['/health']={get:{operationId:'health',summary:'健康检查',tags:['系统'],responses:{200:businessResponse(obj({status:str,service:str}))}}}
paths['/setup-status']={get:{operationId:'setup_status',summary:'首次初始化状态（不返回初始化链接）',tags:['系统'],responses:{200:businessResponse(obj({required:bool}))}}}
export const openapi={openapi:'3.1.0',info:{title:'AuthorizationSystem API',version:'1.0.0',description:'应用、管理员、个人账号及系统 HTTP 接口。OIDC 协议端点以 /oidc/.well-known/openid-configuration 为准；动态人员字段以实际配置为准。'},servers:[{url:'/api'}],paths,components:{securitySchemes:{bearerAuth:{type:'http',scheme:'bearer',description:'OIDC 发行的不透明访问令牌'}},schemas}}
const require=createRequire(import.meta.url)
const assets=dirname(require.resolve('swagger-ui-dist/swagger-ui-bundle.js'))
export function docsHandler(req:IncomingMessage,res:ServerResponse){
  const path=(req.url??'/').split('?')[0]
  const send=(status:number,type:string,data:string|Buffer)=>{res.writeHead(status,{'Content-Type':type,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; font-src 'self' data:; frame-ancestors 'none'; base-uri 'none'"});res.end(data)}
  if(req.method!=='GET')return send(405,'text/plain','Method not allowed')
  if(path==='/openapi.json')return send(200,'application/json; charset=utf-8',JSON.stringify(openapi))
  if(path==='/'||path==='')return send(200,'text/html; charset=utf-8','<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>AuthorizationSystem API</title><link rel="stylesheet" href="/api/docs/swagger-ui.css"><div id="swagger-ui"></div><script src="/api/docs/swagger-ui-bundle.js"></script><script src="/api/docs/init.js"></script></html>')
  if(path==='/init.js')return send(200,'application/javascript','window.onload=()=>SwaggerUIBundle({url:"/api/docs/openapi.json",dom_id:"#swagger-ui",persistAuthorization:false,validatorUrl:null,deepLinking:true});')
  if(path==='/swagger-ui.css'||path==='/swagger-ui-bundle.js')return send(200,path.endsWith('.css')?'text/css':'application/javascript',readFileSync(join(assets,path.slice(1))))
  return send(404,'text/plain','Not found')
}
