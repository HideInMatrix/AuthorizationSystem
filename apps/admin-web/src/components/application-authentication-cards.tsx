import {useEffect,useState} from 'react'
import {ArrowUpRight,Link2,KeyRound,LoaderCircle,Plus} from 'lucide-react'
import {Card,CardHeader,CardTitle,CardContent,CardFooter} from './ui/card'
import {Button} from './ui/button'
import {api,useData} from '../lib/api'
import type {AppDetail,AuthProvider,AuthenticationCapabilities,ChannelPolicy} from '../lib/types'
import {ChannelPolicyFields} from './application-channel-policy'
import {DataState,Field,Form,InlineAction,Select,SelectItem,Status,useActions} from './layout'
import './application-authentication-cards.css'

export function ApplicationAuthenticationCards({app,reload}:{app:AppDetail;reload:()=>void}){
 const capabilities=useData<AuthenticationCapabilities>('/admin/authentication-capabilities')
 const catalog=useData<AuthProvider[]>('/admin/auth-providers')
 const actions=useActions()
 const [policy,setPolicy]=useState<ChannelPolicy>(app.channels.policy)
 const [providerId,setProviderId]=useState('')
 const [registrationPolicy,setRegistrationPolicy]=useState(app.registrationPolicy)
 useEffect(()=>setRegistrationPolicy(app.registrationPolicy),[app.registrationPolicy])
 const savedPolicy=JSON.stringify(app.channels.policy)
 useEffect(()=>{setPolicy(JSON.parse(savedPolicy) as ChannelPolicy)},[savedPolicy])
 const path='/admin/applications/'+app.id
 const allowed=capabilities.data?.policyProfiles[app.system?'center':'business'].allowedLogin??[]
 const supported=capabilities.data?.channels.filter(c=>allowed.includes(c.id))??[]
 const label=(kind:string)=>capabilities.data?.providers.find(p=>p.kind===kind)?.label??kind
 const candidates=(catalog.data??[]).filter(p=>p.enabled&&supported.some(c=>c.providerKind===p.kind)&&!app.externalProviders.some(q=>q.kind===p.kind))
 const selected=candidates.some(p=>p.id===providerId)?providerId:''
 const dirty=JSON.stringify(policy)!==savedPolicy||app.system&&registrationPolicy!==app.registrationPolicy
 return <div className="center-config-grid">
   <Card className="center-config-card">
    <CardHeader><CardTitle><h2><Link2 size={17} aria-hidden="true"/>第三方登录提供方</h2></CardTitle>
     <Button asChild variant="secondary" size="sm" className="center-config-secondary"><a href="#auth-providers">认证管理<ArrowUpRight size={14}/></a></Button>
    </CardHeader>
    <Form className="center-config-form" onSubmit={()=>actions.run(async()=>{
      if(!selected||!app.oidc)return false
      await api(path+'/auth-providers/'+selected,'PUT',{allowed:true});setProviderId('');reload()
    },'提供方已关联')}>
     <CardContent>
      {app.externalProviders.length?<ul className="center-config-rows">{app.externalProviders.map(p=><li key={p.id} className="center-config-provider">
       <div className="center-config-name"><span>{p.name}</span><span>{label(p.kind)}</span></div>
       <Status value={p.enabled}/>
       <InlineAction danger disabled={actions.busy} onClick={async()=>{if(await actions.confirm('解除本应用与该提供方的关联？'))void actions.run(async()=>{await api(path+'/auth-providers/'+p.id,'PUT',{allowed:false});reload()},'提供方已解除关联')}}>解除关联</InlineAction>
      </li>)}</ul>:<div className="center-config-empty"><Link2 size={22} aria-hidden="true"/><span>尚未关联提供方</span></div>}
      {catalog.loading||catalog.error?<DataState load={catalog}>{()=>null}</DataState>:capabilities.error?<DataState load={capabilities}>{()=>null}</DataState>:<Field label="关联全局提供方"><Select name="providerId" value={selected} onValueChange={setProviderId} disabled={!app.oidc||!candidates.length||actions.busy} required placeholder={candidates.length?'选择提供方':'暂无可关联的提供方'}>{candidates.map(p=><SelectItem key={p.id} value={p.id}>{p.name} · {label(p.kind)}</SelectItem>)}</Select></Field>}
     </CardContent>
     <CardFooter className="center-config-footer"><Button type="submit" variant="secondary" className="center-config-secondary" disabled={actions.busy||!selected||!app.oidc}><Plus size={16}/>关联提供方</Button></CardFooter>
    </Form>
   </Card>
   <Card className="center-config-card">
    <CardHeader><CardTitle><h2><KeyRound size={17} aria-hidden="true"/>登录方式</h2></CardTitle></CardHeader>
    <Form className="center-config-form" onSubmit={()=>actions.run(async()=>{
      if(!policy.login.length)throw Error('至少选择一种登录方式')
      if(!app.system&&!await actions.confirm('保存渠道策略会撤销本应用现有协议凭证及未完成的认证请求，但保留已获得的应用授权。继续？'))return false
      await api(path,'PATCH',{channelPolicy:policy,...(app.system?{registrationPolicy}:{})});reload()
    },app.system?'登录方式已保存':'渠道配置已保存')}>
     <CardContent>
      {app.system&&<Field label="注册策略"><Select name="registrationPolicy" value={registrationPolicy} onValueChange={v=>setRegistrationPolicy(v as typeof registrationPolicy)}><SelectItem value="closed">关闭注册</SelectItem><SelectItem value="open">开放注册</SelectItem></Select></Field>}
      <DataState load={capabilities}>{data=><ChannelPolicyFields policy={policy} onChange={setPolicy} available={app.channels.available} providers={app.externalProviders} capabilities={data} system={app.system} busy={actions.busy}/>}</DataState>
     </CardContent>
     <CardFooter className="center-config-footer">{dirty&&<span className="center-config-dirty" role="status">未保存</span>}<Button type="submit" className="center-config-primary" disabled={actions.busy||capabilities.loading||!!capabilities.error}>{actions.busy&&<LoaderCircle size={15} className="animate-spin"/>}保存渠道策略</Button></CardFooter>
    </Form>
   </Card>
  </div>
}
