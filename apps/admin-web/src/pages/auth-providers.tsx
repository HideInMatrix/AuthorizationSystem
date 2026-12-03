import {useEffect,useRef,useState} from 'react'
import {api,useData} from '../lib/api'
import type {AuthProvider,App} from '../lib/types'
import {PageTitle,Panel,DataState,Table,Status,Id,Input,Select,Field,Form,FormButtons,CreateButton,Refresh,useActions,value} from '../components/layout'
export const providerLabels:Record<string,string>={wechat_web:'微信网页',wechat_mini:'微信小程序',wecom_web:'企业微信（扫码 / 工作台免登）'}
function SecretViewer({id}:{id:string}){
 const [secret,setSecret]=useState<string|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState('')
 const generation=useRef(0),pending=useRef(false)
 useEffect(()=>{
   const hide=()=>{if(document.visibilityState==='hidden'){generation.current++;setSecret(null)}}
   document.addEventListener('visibilitychange',hide)
   return()=>{generation.current++;document.removeEventListener('visibilitychange',hide)}
 },[])
 useEffect(()=>{
   if(secret===null)return
   const timer=setTimeout(()=>setSecret(null),30000)
   return()=>clearTimeout(timer)
 },[secret])
 async function reveal(){
   if(pending.current)return
   pending.current=true;setBusy(true);setError('')
   const request=++generation.current
   try{
     const result=await api<{secret:string}>('/admin/auth-providers/'+id+'/secret','POST')
     if(request===generation.current&&document.visibilityState!=='hidden')setSecret(result.secret)
   }catch{if(request===generation.current)setError('无法查看密钥，请重试。')}
   finally{pending.current=false;setBusy(false)}
 }
 return <div className="min-w-32 max-w-72 whitespace-normal">
   {secret===null?<><span className="mono">••••••••</span> <button type="button" className="text-btn" disabled={busy} onClick={()=>void reveal()}>{busy?'读取中…':'查看 Secret'}</button></>:<><code className="block break-all select-all" aria-label="平台 Secret">{secret}</code><div className="toolbar"><button type="button" className="text-btn" onClick={()=>{generation.current++;setSecret(null);setError('')}}>隐藏 Secret</button><button type="button" className="text-btn" onClick={()=>{if(!navigator.clipboard){setError('当前环境不支持自动复制，请手动选中密钥复制。');return}void navigator.clipboard.writeText(secret).then(()=>setError('已复制')).catch(()=>setError('复制失败，请手动选中密钥复制。'))}}>复制</button></div><small className="note">30 秒后自动隐藏</small></>}
   {error&&<small role="status" className="block note">{error}</small>}
 </div>
}
export function AuthProvidersPage(){
 const load=useData<AuthProvider[]>('/admin/auth-providers'),apps=useData<App[]>('/admin/applications'),actions=useActions()
 const [creating,setCreating]=useState(false),[editing,setEditing]=useState<string|null>(null),[kind,setKind]=useState('wechat_web')
 return <><PageTitle title="认证管理" description="统一配置第三方登录提供方，应用按需关联。平台密钥加密保存，不在应用中重复填写。" action={<div className="toolbar"><Refresh onClick={()=>{load.reload();apps.reload()}}/><CreateButton label="新建提供方" onClick={()=>{setCreating(true);setEditing(null)}}/></div>}/>
 <Panel title="登录提供方列表"><DataState load={load} empty="暂无登录提供方，请先新建。">{rows=><Table headers={['名称','渠道','平台 AppID / CorpID','AgentID','Secret','关联应用','状态','操作']}>{rows.map(p=><tr key={p.id}><td>{p.name}<div className="note"><Id value={p.id}/></div></td><td>{providerLabels[p.kind]}</td><td>{p.appId}{p.unionScope&&<div className="note">开放平台：{p.unionScope}</div>}</td><td>{p.agentId??'—'}</td><td>{editing===p.id?<span className="mono">••••••••</span>:<SecretViewer key={p.id+':'+(p.kind)+':'+p.appId+':'+p.agentId} id={p.id}/>}</td><td>{p.applicationIds?.map(id=>apps.data?.find(a=>a.id===id)?.name??id).join('、')||'未关联'}</td><td><Status value={p.enabled}/></td><td><div className="toolbar"><button className="text-btn" onClick={()=>{setEditing(p.id);setCreating(false)}}>编辑</button><button className="text-btn" onClick={()=>{if(window.confirm(p.enabled?'停用会阻止所有关联应用使用该提供方进行新登录，继续？':'启用此提供方？'))void actions.run(async()=>{await api('/admin/auth-providers/'+p.id,'PATCH',{enabled:!p.enabled});load.reload()})}}>{p.enabled?'停用':'启用'}</button><button className="text-btn danger-text" disabled={p.enabled||!!p.applicationIds?.length} title={p.enabled?'请先停用':p.applicationIds?.length?'请先解除应用关联':undefined} onClick={()=>{if(window.confirm('删除已停用且未关联的提供方？'))void actions.run(async()=>{await api('/admin/auth-providers/'+p.id,'DELETE');load.reload()})}}>删除</button></div></td></tr>)}</Table>}</DataState></Panel>
 {creating&&<Panel title="新建登录提供方"><Form onSubmit={data=>actions.run(async()=>{await api('/admin/auth-providers','POST',{name:value(data,'name'),kind,appId:value(data,'appId'),secret:value(data,'secret'),...(kind==='wecom_web'?{agentId:value(data,'agentId')}:{unionScope:value(data,'unionScope').trim()||null})});setCreating(false);load.reload()})}><div className="form-grid"><Field label="提供方名称"><Input name="name" required maxLength={100}/></Field><Field label="登录渠道"><Select value={kind} onChange={e=>setKind(e.target.value)}>{Object.entries(providerLabels).map(([key,label])=><option key={key} value={key}>{label}</option>)}</Select></Field><Field label="AppID / CorpID"><Input name="appId" required/></Field>{kind==='wecom_web'&&<Field label="AgentID"><Input name="agentId" required/></Field>}{kind!=='wecom_web'&&<Field label="微信开放平台标识（可选）" help="仅实际绑定同一微信开放平台账号的应用填写相同标识；留空只使用 OpenID。"><Input name="unionScope" pattern="[-a-zA-Z0-9_]{1,100}" maxLength={100}/></Field>}<Field label="平台 Secret"><Input name="secret" type="password" autoComplete="new-password" required/></Field></div><p className="note">平台标识决定身份命名空间，后续可在编辑中纠正；变更会影响所有关联应用。</p><FormButtons busy={actions.busy} label="创建提供方" cancel={()=>setCreating(false)}/></Form></Panel>}
 {editing&&load.data?.filter(p=>p.id===editing).map(p=><ProviderEditor key={p.id} provider={p} close={()=>setEditing(null)} reload={load.reload}/>)}</>
}
function ProviderEditor({provider:p,close,reload}:{provider:AuthProvider;close:()=>void;reload:()=>void}){
 const [kind,setKind]=useState(p.kind),[appId,setAppId]=useState(p.appId),[agentId,setAgentId]=useState(p.agentId??''),[unionScope,setUnionScope]=useState(p.unionScope??''),actions=useActions()
 const namespaceChanged=kind!==p.kind||appId.trim()!==p.appId
 const scope=kind==='wecom_web'?null:unionScope.trim()||null
 const changed=namespaceChanged||(kind==='wecom_web'?agentId.trim():null)!==p.agentId||scope!==p.unionScope
 return <Panel title={'编辑 · '+p.name} description={'保留提供方 ID 和应用关联（'+(p.applicationIds?.length??0)+' 个）。'}><Form onSubmit={data=>actions.run(async()=>{
   const secret=value(data,'secret')
   if(changed&&!window.confirm('修改平台标识将撤销关联应用当前的认证凭证，以及由原渠道产生的自动授权；用户需重新认证。已有统一账号和身份绑定保留，不会迁移到其他企业。确认保存？'))return
   if(!changed&&secret&&!window.confirm('轮换平台 Secret 将影响全部关联应用，继续？'))return
   await api('/admin/auth-providers/'+p.id,'PATCH',{name:value(data,'name'),kind,appId:appId.trim(),agentId:kind==='wecom_web'?agentId.trim():null,unionScope:scope,...(changed?{confirmReconfigure:true}:{}),...(secret?{secret}:{})})
   close();reload()
 })}><div className="form-grid">
 <Field label="提供方名称"><Input name="name" defaultValue={p.name} required maxLength={100}/></Field>
 <Field label="登录渠道"><Select name="kind" value={kind} onChange={e=>setKind(e.target.value as AuthProvider['kind'])}>{Object.entries(providerLabels).map(([key,label])=><option key={key} value={key}>{label}</option>)}</Select></Field>
 <Field label="AppID / CorpID"><Input name="appId" value={appId} onChange={e=>setAppId(e.target.value)} required maxLength={100}/></Field>
 {kind==='wecom_web'&&<Field label="AgentID"><Input name="agentId" value={agentId} onChange={e=>setAgentId(e.target.value)} required pattern="[0-9]{1,15}" maxLength={15}/></Field>}
 {kind!=='wecom_web'&&<Field label="微信开放平台标识（可选）" help="必须与真实微信开放平台绑定关系一致。不能把不同开放平台配置为相同标识。"><Input name="unionScope" value={unionScope} onChange={e=>setUnionScope(e.target.value)} pattern="[-a-zA-Z0-9_]{1,100}" maxLength={100}/></Field>}
 <Field label="平台 Secret" help={namespaceChanged?'更换渠道或 AppID / CorpID 必须填写对应平台的新 Secret。':changed?'请核对 Secret 是否属于修改后的平台应用；留空保留原密钥。':'留空保留原密钥，可在列表中主动查看。'}><Input name="secret" type="password" autoComplete="new-password" required={namespaceChanged}/></Field>
 </div>{changed&&<p className="note">保存后关联应用用户需重新认证；原有账号、身份绑定及人工授权不变。</p>}
 <FormButtons busy={actions.busy} cancel={close}/></Form></Panel>
}
