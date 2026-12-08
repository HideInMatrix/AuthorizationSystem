import {SettingsLayout} from '../components/task-layout'
import {useState,useEffect,type ReactNode} from 'react'
import {Link2,Plus,ShieldCheck,CircleCheck,CircleMinus,CircleAlert,CircleX} from 'lucide-react'
import {Card,CardHeader,CardTitle,CardContent} from '../components/ui/card'
import {Button} from '../components/ui/button'
import {api,useData} from '../lib/api'
import {auth,clearLogin} from '../lib/auth'
import type {PersonalProfile,Session,LoginBinding,Field as FieldDef} from '../lib/types'
import {Panel,Id,Input,Field,Form,FormButtons,useActions,value,fmt,DataState,InlineAction} from '../components/layout'
import {SessionList} from '../components/session-list'
export function MySessionsPage({profile}:{profile:PersonalProfile}){
  const load=useData<Session[]>('/me/sessions'),actions=useActions(),[tab,setTab]=useState(()=>new URLSearchParams(location.search).has('identity_binding')?'identities':'profile')
  return <><SettingsLayout value={tab} onValueChange={setTab} items={[{id:'profile',label:'账号信息'},{id:'identities',label:'第三方身份'},{id:'sessions',label:'登录会话'},{id:'password',label:'修改密码'}]}>{tab==='profile'?<AccountInformation profile={profile}/>:tab==='identities'?<PersonalIdentities profile={profile}/>:tab==='sessions'?<div className="settings-section"><SessionList own load={load} revokePath="/me/sessions/revoke"/></div>:<Panel title="修改密码" description="修改密码后，当前账号全部会话将退出。"><Form onSubmit={data=>actions.run(async()=>{if(value(data,'password')!==value(data,'confirm'))throw new Error('两次新密码不一致');await api('/me/password','POST',{oldPassword:value(data,'old'),newPassword:value(data,'password')});await clearLogin('会话已撤销或凭证已变更，请重新登录。',true)})}><div className="form-grid"><Field label="当前密码"><Input name="old" type="password" required autoComplete="current-password"/></Field><Field label="新密码"><Input name="password" type="password" minLength={12} required autoComplete="new-password"/></Field><Field label="再次输入新密码"><Input name="confirm" type="password" minLength={12} required autoComplete="new-password"/></Field></div><FormButtons busy={actions.busy} label="修改密码"/></Form></Panel>}</SettingsLayout></>
}

type OwnField=Pick<FieldDef,'id'|'code'|'name'|'type'|'options'>&{value:unknown}
function displayOwnField(field:OwnField){
 const v=field.value
 if(v===null||v===undefined||v==='')return '未填写'
 const option=(code:unknown)=>field.options?.find(o=>o.code===code)?.name??String(code)
 if(field.type==='boolean')return v===true?'是':'否'
 if(field.type==='multi_select'&&Array.isArray(v))return v.map(option).join('、')||'未填写'
 if(field.type==='single_select')return option(v)
 if(field.type==='datetime'&&typeof v==='string')return fmt(v)
 return String(v)
}
function AccountStatus({tone,children}:{tone:'good'|'warning'|'muted'|'bad';children:ReactNode}){
 const Icon={good:CircleCheck,warning:CircleAlert,muted:CircleMinus,bad:CircleX}[tone]
 const color={good:'text-success',warning:'text-warning',muted:'text-muted-foreground',bad:'text-destructive'}[tone]
 return <span className={'inline-flex items-center gap-2 text-sm '+color}><Icon size={16} className="shrink-0" aria-hidden="true"/>{children}</span>
}
function AccountInformation({profile}:{profile:PersonalProfile}){
 const actions=useActions(),load=useData<OwnField[]>('/me/person-fields')
 const account=profile.account
 const password=account.initialPassword?<AccountStatus tone="warning">待设置个人密码</AccountStatus>:account.hasPassword?<AccountStatus tone="good">已设置个人密码</AccountStatus>:<AccountStatus tone="muted">尚未设置密码</AccountStatus>
 function contact(rows:OwnField[],code:string){
   const field=rows.find(f=>f.code===code)
   if(!field)return <span className="text-muted-foreground font-normal">未开放展示</span>
   if(field.value===null||field.value===undefined||field.value==='')return <span className="text-muted-foreground font-normal">未设置</span>
   return <span className="break-all">{displayOwnField(field)}</span>
 }
 return <Panel title="账号信息">
   <section aria-label="账号安全">
     <h3 className="subheading">账号安全</h3>
     <div className="form-grid">
       <Field label="人员 ID"><Id value={profile.personId}/></Field>
       <Field label="账号状态">{account.status==='active'?<AccountStatus tone="good">已启用</AccountStatus>:<AccountStatus tone="bad">{account.status==='disabled'?'已停用':'状态异常'}</AccountStatus>}</Field>
       <Field label="密码状态">{password}</Field>
     </div>
     {!account.username&&<p className="note mt-3">尚未设置密码登录账号；可通过小程序授权手机号，或联系管理员补充登录账号。已绑定的第三方身份仍可正常认证。</p>}
     {account.username&&(!account.hasPassword||account.initialPassword)&&<><p className="note mt-3">通过已绑定第三方身份重新验证，即可设置个人密码。共享默认密码不能独立登录。</p><Button variant="outline" className="mt-2" disabled={actions.busy} onClick={()=>void actions.run(()=>auth.signinRedirect({prompt:'login'}))}>验证身份并设置个人密码</Button></>}
   </section>
   <section aria-label="登录标识" className="mt-4 border-t border-border pt-4">
     <h3 className="subheading">登录标识</h3>
     <div className="form-grid">
       <Field label="登录账号"><span className="break-all">{account.username??<span className="text-muted-foreground font-normal">未设置</span>}</span></Field>
       <Field label="邮箱">{load.loading?<span className="text-muted-foreground">加载中</span>:load.error?<span className="text-muted-foreground">读取失败</span>:contact(load.data??[],'email')}</Field>
       <Field label="手机号">{load.loading?<span className="text-muted-foreground">加载中</span>:load.error?<span className="text-muted-foreground">读取失败</span>:contact(load.data??[],'mobile')}</Field>
     </div>
   </section>
   <section aria-label="个人资料" className="mt-4 border-t border-border pt-4">
     <h3 className="subheading">个人资料</h3>
     <DataState load={load}>{rows=>{
       const other=rows.filter(f=>f.code!=='email'&&f.code!=='mobile')
       return other.length?<div className="form-grid">{other.map(field=><Field key={field.id} label={field.name}><span className="break-all">{displayOwnField(field)}</span></Field>)}</div>:<p className="note">暂无可展示的个人资料</p>
     }}</DataState>
   </section>
 </Panel>
}

type IdentityCatalog={secure:boolean;bindings:LoginBinding[];providers:{id:string;name:string;label:string;bound:boolean}[]}
const bindingKey='authsys-self-binding'
const identityLabel=(provider:string)=>({wecom:'企业微信',wechat:'微信',wechat_web:'微信网页',wechat_mini:'微信小程序',wechat_union:'微信开放平台关联身份',phone:'已验证手机号'} as Record<string,string>)[provider]??provider
function PersonalIdentities({profile}:{profile:PersonalProfile}){
 const load=useData<IdentityCatalog>('/me/identities',true),actions=useActions()
 const [ticket,setTicket]=useState(()=>new URLSearchParams(location.search).get('identity_binding'))
 const [pending,setPending]=useState(()=>{try{return JSON.parse(sessionStorage.getItem(bindingKey)??'null') as {verifier:string;providerName:string;accountId:string}|null}catch{return null}})
 useEffect(()=>{
   const url=new URL(location.href)
   if(url.searchParams.has('identity_binding')){url.searchParams.delete('identity_binding');history.replaceState(null,'',url.pathname+url.search+url.hash)}
 },[])
 const valid=!!ticket&&ticket!=='failed'&&pending?.accountId===profile.personId
 function discard(){sessionStorage.removeItem(bindingKey);setPending(null);setTicket(null)}
 async function start(provider:IdentityCatalog['providers'][number]){
   await actions.run(async()=>{
     const proof=await api<{authorizationUrl:string;verifier:string}>('/me/identities/start','POST',{providerId:provider.id})
     sessionStorage.setItem(bindingKey,JSON.stringify({verifier:proof.verifier,providerName:provider.name,accountId:profile.personId}))
     location.assign(proof.authorizationUrl)
   })
 }
 async function finish(){
   if(!valid||!pending||!ticket)return
   await actions.run(async()=>{await api('/me/identities/finish','POST',{ticket,verifier:pending.verifier});discard();load.reload()},'第三方身份已绑定')
 }
 async function unbind(binding:LoginBinding){
   if(!await actions.confirm('解除此登录身份的绑定？相关会话将失效；系统会确保保留至少一种登录方式。'))return
   await actions.run(async()=>{
     const result=await api<{reauthRequired:boolean}>('/me/identities/'+binding.id,'DELETE')
     if(result.reauthRequired){await clearLogin('登录身份已解除，请重新登录。',true);return}
     load.reload()
   },'已解除绑定')
 }
 return <div className="settings-section flex flex-col gap-4">
  {ticket&&<Card><CardHeader><CardTitle><h2 className="text-base font-semibold">{valid?'确认绑定':'第三方验证未完成'}</h2></CardTitle></CardHeader><CardContent className="flex flex-col gap-3">
    {valid?<><p className="flex items-center gap-2"><ShieldCheck size={18}/>{pending?.providerName}身份已验证，确认关联至当前账号 {profile.account.username??profile.name??''}。</p><div className="flex justify-end gap-2"><Button variant="secondary" onClick={discard}>取消</Button><Button disabled={actions.busy} onClick={()=>void finish()}>确认绑定</Button></div></>:<><p>验证失败、已过期或当前账号已变化，请重新发起验证。</p><div className="flex justify-end"><Button variant="secondary" onClick={discard}>返回</Button></div></>}
  </CardContent></Card>}
  <DataState load={load}>{data=><>
   <Card><CardHeader><CardTitle><h2 className="flex items-center gap-2 text-base font-semibold"><Link2 size={17}/>已绑定身份</h2></CardTitle></CardHeader><CardContent>
    {data.bindings.length?<ul className="divide-y divide-border">{data.bindings.map(b=><li key={b.id} className="flex min-h-15 items-center gap-3 py-3"><div className="min-w-0 flex-1"><div className="font-medium flex flex-wrap items-center gap-2">{identityLabel(b.provider)}<AccountStatus tone="good">已绑定</AccountStatus></div><div className="text-sm text-muted-foreground break-all">{b.namespace} · {fmt(b.createdAt)}</div></div><InlineAction danger disabled={actions.busy} onClick={()=>void unbind(b)}>解除绑定</InlineAction></li>)}</ul>:<div className="py-8 flex justify-center"><AccountStatus tone="muted">尚未绑定第三方身份</AccountStatus></div>}
    {data.bindings.some(b=>b.provider==='wechat_union')&&<p className="note mt-2">微信开放平台关联身份仍存在时，重新验证可能恢复对应微信绑定。</p>}
   </CardContent></Card>
   <Card><CardHeader><CardTitle><h2 className="text-base font-semibold">可绑定的第三方提供方</h2></CardTitle></CardHeader><CardContent>
    {data.providers.length?<ul className="divide-y divide-border">{data.providers.map(p=><li key={p.id} className="flex min-h-15 items-center gap-3 py-3"><div className="flex-1 min-w-0"><div className="font-medium">{p.name}</div><div className="text-sm text-muted-foreground flex flex-wrap items-center gap-2">{p.label}<AccountStatus tone={p.bound?'good':'muted'}>{p.bound?'已绑定':'未绑定'}</AccountStatus></div></div><Button variant="secondary" disabled={actions.busy||p.bound||!data.secure||!!ticket} onClick={()=>void start(p)}><Plus size={16}/>绑定身份</Button></li>)}</ul>:<div className="py-8 text-center text-muted-foreground">暂无可绑定的提供方</div>}
    {!data.secure&&data.providers.length>0&&<p className="note mt-2">第三方身份验证需要 HTTPS。</p>}
   </CardContent></Card>
  </>}</DataState>
 </div>
}
