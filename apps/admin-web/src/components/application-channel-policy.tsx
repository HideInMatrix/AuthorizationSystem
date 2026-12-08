import type {AuthenticationCapabilities,AuthProvider,ChannelPolicy,LoginChannel} from '../lib/types'
import {Check} from './layout'
import './application-channel-policy.css'

// Registration is configured only through the channel editor. Keep the API's
// application-wide gate synchronized; never reopen a previously closed app
// merely because a dormant channel flag exists in its stored configuration.
export function registrationSettings(policy:ChannelPolicy){
 return {channelPolicy:policy,registrationPolicy:policy.registration.length?'open' as const:'closed' as const}
}
export function effectiveChannelPolicy(policy:ChannelPolicy,registrationPolicy:'open'|'closed'){
 return registrationPolicy==='open'?policy:{...policy,registration:[]}
}

const operations: (keyof ChannelPolicy)[]=['login','registration','autoGrant']
const labels:Record<keyof ChannelPolicy,string>={login:'登录',registration:'注册',autoGrant:'自动授权'}

export function ChannelPolicyFields({policy,onChange,available,capabilities,system=false,providers=[],busy=false}:{policy:ChannelPolicy;onChange:(policy:ChannelPolicy)=>void;available:LoginChannel[];capabilities:AuthenticationCapabilities;system?:boolean;providers?:AuthProvider[];busy?:boolean}){
 const profile=capabilities.policyProfiles[system?'center':'business']
 const channels=capabilities.channels.filter(c=>!c.providerKind||providers.some(p=>p.kind===c.providerKind))
 function change(operation:keyof ChannelPolicy,channel:LoginChannel,on:boolean){
  if(busy||!profile.operations.includes(operation)||!profile.allowedLogin.includes(channel)||operation==='login'&&profile.requiredLogin.includes(channel))return
  if(operation!=='login'&&(!policy.login.includes(channel)||operation==='registration'&&!channels.find(c=>c.id===channel)?.registration))return
  if(operation==='login'&&!on){onChange({login:policy.login.filter(c=>c!==channel),registration:policy.registration.filter(c=>c!==channel),autoGrant:policy.autoGrant.filter(c=>c!==channel)});return}
  const selected=new Set(policy[operation]);if(on)selected.add(channel);else selected.delete(channel)
  onChange({...policy,[operation]:capabilities.channels.map(c=>c.id).filter(c=>selected.has(c))})
 }
 return <ul className="channel-policy-list" data-slot="channel-policy-fields" aria-label="登录渠道策略">{channels.map(c=>{
  const linked=providers.find(p=>p.kind===c.providerKind)
  const allowed=profile.allowedLogin.includes(c.id),fixed=profile.requiredLogin.includes(c.id)
  const status=!allowed?'当前应用不支持':!c.providerKind?'系统内置'+(fixed?' · 固定启用':''):linked?linked.name+(linked.enabled?'':' · 已停用'):available.includes(c.id)?'已关联并启用':'未关联提供方'
  return <li key={c.id} data-channel={c.id} className="channel-policy-row">
   <div className="channel-policy-name"><span>{c.label}</span><span>{status}{c.providerKind&&linked?.enabled&&policy.login.includes(c.id)&&!capabilities.secureIssuer&&(c.browser||c.id==='wecom_workbench')?' · 需要 HTTPS':''}</span></div>
   <div className="channel-policy-options">{operations.map(operation=>{
    const supported=allowed&&profile.operations.includes(operation)&&(operation!=='registration'||c.registration)
    const locked=operation==='login'&&fixed
    const disabled=busy||!supported||locked||operation!=='login'&&!policy.login.includes(c.id)
    const reason=!allowed?'当前应用不支持此渠道':!profile.operations.includes(operation)?operation==='registration'?'认证中心当前关闭自主注册，需另行开放注册流程':'认证中心采用认证后访问，无需应用自动授权':operation==='registration'&&!c.registration?'此渠道不支持注册':locked?'系统固定启用':operation!=='login'&&!policy.login.includes(c.id)?'请先允许登录':undefined
    return <div key={operation} data-operation={operation} data-locked={locked} data-unavailable={!supported} className="channel-policy-option" title={reason}>
      <Check aria-label={c.label+'允许'+labels[operation]} aria-description={reason} label={labels[operation]} checked={supported&&(locked||policy[operation].includes(c.id))} disabled={disabled} onCheckedChange={v=>change(operation,c.id,v)}/>
    </div>
   })}</div>
  </li>
 })}</ul>
}
