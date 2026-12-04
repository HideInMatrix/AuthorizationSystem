import type Provider from 'oidc-provider'
import type {TokenEndpointGrantContext} from 'oidc-provider'
import {authenticationRegistry} from '#src/authentication/registry'
import type {GrantServices} from '#src/oidc/grants/contracts'
import {miniLogin} from '#src/oidc/grants/wechat-mini'
import {workbenchLogin} from '#src/oidc/grants/wecom-workbench'
type GrantHandler=(services:GrantServices,ctx:TokenEndpointGrantContext)=>Promise<void>
const handlers:Readonly<Record<string,GrantHandler>>={mini:miniLogin,workbench:workbenchLogin}
export function registerExtensionGrants(provider:Provider,services:GrantServices){
  for(const descriptor of authenticationRegistry.grants()){
    const handler=handlers[descriptor.handler]
    if(!handler)throw new Error('Unregistered grant handler: '+descriptor.handler)
    provider.registerGrantType(descriptor.type,ctx=>handler(services,ctx),descriptor.parameters)
  }
}
