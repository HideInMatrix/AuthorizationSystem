import {AccessError} from '#src/common/errors'
import type {AuthenticationAdapter,ChannelDescriptor,ProviderConfig,VerifiedIdentity,IdentityKey} from '#src/authentication/contracts'
import {wechatWebAdapter} from '#src/authentication/adapters/wechat-web'
import {wechatMiniAdapter} from '#src/authentication/adapters/wechat-mini'
import {wecomAdapter} from '#src/authentication/adapters/wecom'
import {text} from '#src/authentication/adapters/shared'

const builtIn:ChannelDescriptor[]=[
  {id:'password',label:'邮箱 / 密码',providerKind:null,browser:true,registration:true},
  {id:'sso',label:'统一 SSO 会话',providerKind:null,browser:true,registration:false},
]
/** Explicit trusted code registration; no runtime uploaded plugins or URLs. */
export class AuthenticationRegistry{
  private readonly byKind=new Map<string,AuthenticationAdapter>()
  private readonly byChannel=new Map<string,ChannelDescriptor>()
  constructor(adapters:readonly AuthenticationAdapter[]){
    this.byChannel.set(builtIn[0].id,builtIn[0])
    const grants=new Set<string>()
    for(const adapter of adapters){
      if(!/^[a-z][a-z0-9_-]{0,63}$/.test(adapter.kind)||this.byKind.has(adapter.kind)||! /^[a-z][a-z0-9_-]{0,63}$/.test(adapter.identityProvider)||['password','phone','sso'].includes(adapter.identityProvider))throw new Error('Duplicate or invalid adapter kind')
      if(adapter.correlationProvider&&(!/^[a-z][a-z0-9_-]{0,63}$/.test(adapter.correlationProvider)||['password','phone','sso',adapter.identityProvider].includes(adapter.correlationProvider)))throw new Error('Invalid correlation provider')
      if(!adapter.channels.some(c=>c.id===adapter.kind))throw new Error('Adapter must declare primary channel')
      for(const channel of adapter.channels){
        if(channel.id==='sso'||this.byChannel.has(channel.id)||channel.providerKind!==adapter.kind||!/^[a-z][a-z0-9_-]{0,63}$/.test(channel.id)||(channel.browser&&!adapter.begin))throw new Error('Invalid adapter channel')
        this.byChannel.set(channel.id,channel)
      }
      for(const grant of adapter.grants??[]){
        if(grants.has(grant.type)||!adapter.channels.some(c=>c.id===grant.channel))throw new Error('Invalid adapter grant')
        grants.add(grant.type)
      }
      this.byKind.set(adapter.kind,adapter)
    }
    this.byChannel.set(builtIn[1].id,builtIn[1])
  }
  kinds(){return [...this.byKind.keys()]}
  channels(){return [...this.byChannel.values()]}
  channel(id:string){return this.byChannel.get(id)}
  find(kind:string){return this.byKind.get(kind)}
  require(kind:string){const a=this.find(kind);if(!a)throw new AccessError('INVALID_CONFIG');return a}
  channelsFor(kind:string){return this.find(kind)?.channels??[]}
  grants(){return [...this.byKind.values()].flatMap(a=>a.grants??[])}
  browser(kind:string){return this.channel(kind)?.browser===true&&!!this.find(kind)?.begin}
  formOrigins(){return [...new Set([...this.byKind.values()].flatMap(a=>a.formOrigins??[]))]}
  descriptors(){return this.kinds().map(kind=>{const a=this.require(kind);return {kind,label:a.label,fields:a.fields,channels:a.channels,capabilities:{browser:this.browser(kind),phone:!!a.verifyPhone}}})}
  validate(config:ProviderConfig){return this.require(config.kind).validateConfig(config)}
  async verify(config:ProviderConfig,code:string,transport:typeof fetch=fetch):Promise<VerifiedIdentity>{
    text(code)
    const adapter=this.require(config.kind),validated=adapter.validateConfig(config)
    const proof=await adapter.verify(validated,code,transport)
    if(!proof||typeof proof.subject!=='string'||!proof.subject||proof.subject.length>512||proof.subject.includes('\u0000')||!this.matches(config.kind,config.appId,proof)||!this.validAliases(config.kind,config.unionScope??null,proof.aliases??[]))throw new AccessError('EXTERNAL_CREDENTIAL_INVALID')
    return proof
  }
  matches(kind:string,namespace:string,identity:IdentityKey){return this.find(kind)?.identityProvider===identity.provider&&namespace===identity.namespace}
  validAliases(kind:string,scope:string|null,aliases:readonly IdentityKey[]){
    const adapter=this.find(kind)
    return aliases.length<=1&&aliases.every(alias=>!!scope&&adapter?.correlationProvider===alias.provider&&alias.namespace===scope&&typeof alias.subject==='string'&&alias.subject.length>0&&alias.subject.length<=512&&!alias.subject.includes('\u0000'))
  }
  begin(kind:string,config:Pick<ProviderConfig,'appId'|'agentId'|'options'>,callback:string,state:string,channel=kind){
    const adapter=this.require(kind)
    if(!adapter.begin||!adapter.channels.some(c=>c.id===channel))throw new AccessError('EXTERNAL_PROVIDER_UNAVAILABLE')
    if(new URL(callback).protocol!=='https:')throw new AccessError('EXTERNAL_HTTPS_REQUIRED')
    return adapter.begin(config,callback,state,channel)
  }
}
// Order is not a security decision. Every channel is independently evaluated.
export const authenticationRegistry=new AuthenticationRegistry([wecomAdapter,wechatWebAdapter,wechatMiniAdapter])
