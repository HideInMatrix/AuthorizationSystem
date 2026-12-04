/** Authentication boundary: no person ID, business grants, cookies or tokens. */
export type IdentityKey={provider:string;namespace:string;subject:string}
export type VerifiedIdentity=IdentityKey&{aliases?:IdentityKey[]}
export type ProviderConfig={kind:string;appId:string;secret:string;agentId?:string|null;unionScope?:string|null;options?:Record<string,string>}
export type ConfigField={key:string;label:string;required:boolean;secret?:boolean;pattern?:string;maxLength?:number;help?:string}
export type ClientMode='public'|'confidential'
export type GrantDescriptor={type:string;channel:string;clientMode:ClientMode;parameters:string[];handler:string}
export type ChannelDescriptor={id:string;label:string;registration:boolean;providerKind:string|null;browser:boolean;legacySource?:string}
export interface AuthenticationAdapter {
  readonly kind:string
  readonly label:string
  readonly identityProvider:string
  readonly channels:readonly ChannelDescriptor[]
  readonly fields:readonly ConfigField[]
  readonly correlationProvider?:string
  readonly grants?:readonly GrantDescriptor[]
  readonly formOrigins?:readonly string[]
  validateConfig(config:ProviderConfig):ProviderConfig
  verify(config:ProviderConfig,code:string,transport:typeof fetch):Promise<VerifiedIdentity>
  begin?(config:Pick<ProviderConfig,'appId'|'agentId'|'options'>,callback:string,state:string,channel:string):string
  verifyPhone?(config:ProviderConfig,code:string,transport:typeof fetch):Promise<string>
}
export function identityKey(input:IdentityKey):IdentityKey{
  return {provider:input.provider,namespace:input.namespace,subject:input.subject}
}
