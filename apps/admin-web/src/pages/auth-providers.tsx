import {useEffect,useRef,useState} from 'react'
import {api,useData} from '../lib/api'
import type {AuthProvider,App,AuthenticationCapabilities,AdapterDescriptor} from '../lib/types'
import {PageTitle,Panel,DataState,Table,Status,Id,Input,Select,Field,Form,FormButtons,CreateButton,Refresh,useActions,value} from '../components/layout'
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
 const load=useData<AuthProvider[]>('/admin/auth-providers'),apps=useData<App[]>('/admin/applications'),actions=useActions(),capabilities=useData<AuthenticationCapabilities>('/admin/authentication-capabilities')
 const [creating,setCreating]=useState(false),[editing,setEditing]=useState<string|null>(null)
 return <><PageTitle title="认证管理" description="统一配置第三方登录提供方，应用按需关联。平台密钥加密保存，不在应用中重复填写。" action={<div className="toolbar"><Refresh onClick={()=>{load.reload();apps.reload();capabilities.reload()}}/><CreateButton label="新建提供方" onClick={()=>{setCreating(true);setEditing(null)}}/></div>}/>
 <Panel title="登录提供方列表"><DataState load={load} empty="暂无登录提供方，请先新建。">{rows=><Table headers={['名称','渠道','平台 AppID / CorpID','AgentID','Secret','关联应用','状态','操作']}>{rows.map(p=><tr key={p.id}><td>{p.name}<div className="note"><Id value={p.id}/></div></td><td>{capabilities.data?.providers.find(a=>a.kind===p.kind)?.label??p.kind}</td><td>{p.appId}{p.unionScope&&<div className="note">开放平台：{p.unionScope}</div>}</td><td>{p.agentId??'—'}</td><td>{editing===p.id?<span className="mono">••••••••</span>:<SecretViewer key={p.id+':'+(p.kind)+':'+p.appId+':'+p.agentId} id={p.id}/>}</td><td>{p.applicationIds?.map(id=>apps.data?.find(a=>a.id===id)?.name??id).join('、')||'未关联'}</td><td><Status value={p.enabled}/></td><td><div className="toolbar"><button className="text-btn" onClick={()=>{setEditing(p.id);setCreating(false)}}>编辑</button><button className="text-btn" onClick={()=>{if(window.confirm(p.enabled?'停用会阻止所有关联应用使用该提供方进行新登录，继续？':'启用此提供方？'))void actions.run(async()=>{await api('/admin/auth-providers/'+p.id,'PATCH',{enabled:!p.enabled});load.reload()})}}>{p.enabled?'停用':'启用'}</button><button className="text-btn danger-text" disabled={p.enabled||!!p.applicationIds?.length} title={p.enabled?'请先停用':p.applicationIds?.length?'请先解除应用关联':undefined} onClick={()=>{if(window.confirm('删除已停用且未关联的提供方？'))void actions.run(async()=>{await api('/admin/auth-providers/'+p.id,'DELETE');load.reload()})}}>删除</button></div></td></tr>)}</Table>}</DataState></Panel>
 {capabilities.error&&<p className="note danger-text">认证能力加载失败：{capabilities.error}</p>}
 {creating&&capabilities.data&&<ProviderEditor descriptors={capabilities.data.providers} close={()=>setCreating(false)} reload={load.reload}/>}
 {editing&&capabilities.data&&load.data?.filter(p=>p.id===editing).map(p=><ProviderEditor key={p.id} provider={p} descriptors={capabilities.data!.providers} close={()=>setEditing(null)} reload={load.reload}/>)}</>
}
function ProviderEditor({provider:p,descriptors,close,reload}:{provider?:AuthProvider;descriptors:AdapterDescriptor[];close:()=>void;reload:()=>void}){
 const [kind,setKind]=useState(p?.kind??descriptors.find(d=>d.kind==='wechat_web')?.kind??descriptors[0]?.kind??''),actions=useActions()
 const descriptor=descriptors.find(d=>d.kind===kind)
 const [fields,setFields]=useState<Record<string,string>>(()=>p?{appId:p.appId,agentId:p.agentId??'',unionScope:p.unionScope??'',...p.options}:{})
 const namespaceChanged=!!p&&(kind!==p.kind||(fields.appId??'').trim()!==p.appId)
 if(!descriptor)return <p className="note">没有可用的认证适配器。</p>
 const publicOptions=Object.fromEntries(descriptor.fields.filter(f=>!f.secret&&!['appId','agentId','unionScope','secret'].includes(f.key)).map(f=>[f.key,fields[f.key]??'']))
 const changed=!!p&&(namespaceChanged||(fields.agentId?.trim()||null)!==p.agentId||(fields.unionScope?.trim()||null)!==p.unionScope||JSON.stringify(publicOptions)!==JSON.stringify(p.options??{}))
 return <Panel title={p?'编辑 · '+p.name:'新建登录提供方'} description={p?'保留提供方 ID 和应用关联（'+(p.applicationIds?.length??0)+' 个）。':undefined}><Form onSubmit={data=>actions.run(async()=>{
   const secret=value(data,'secret'),options={...publicOptions}
   for(const f of descriptor.fields)if(f.secret&&f.key!=='secret'&&value(data,f.key))options[f.key]=value(data,f.key)
   const changedOptions=Object.keys(options).some(k=>options[k]!==p?.options?.[k])
   const reconfigured=changed||changedOptions
   if(p&&reconfigured&&!window.confirm('修改平台标识或配置将撤销关联应用当前的认证凭证及相关自动授权；已有人员和身份绑定保留。确认保存？'))return
   if(p&&!reconfigured&&secret&&!window.confirm('轮换平台 Secret 将影响全部关联应用，继续？'))return
   const body={name:value(data,'name'),kind,appId:(fields.appId??'').trim(),agentId:descriptor.fields.some(f=>f.key==='agentId')?(fields.agentId??'').trim():null,unionScope:descriptor.fields.some(f=>f.key==='unionScope')?fields.unionScope?.trim()||null:null,options,...(secret?{secret}:{}),...(p&&reconfigured?{confirmReconfigure:true}:{})}
   await api(p?'/admin/auth-providers/'+p.id:'/admin/auth-providers',p?'PATCH':'POST',body)
   close();reload()
 })}><div className="form-grid">
 <Field label="提供方名称"><Input name="name" defaultValue={p?.name??''} required maxLength={100}/></Field>
 <Field label="登录渠道"><Select name="kind" value={kind} onChange={e=>{setKind(e.target.value);setFields({appId:fields.appId??''})}}>{descriptors.map(d=><option key={d.kind} value={d.kind}>{d.label}</option>)}</Select></Field>
 {descriptor.fields.map(f=><Field key={kind+':'+f.key} label={f.label} help={f.secret&&p&&!namespaceChanged?'留空保留原密钥。':f.help}>{f.secret?<Input name={f.key} type="password" autoComplete="new-password" required={f.required&&(!p||namespaceChanged)} maxLength={f.maxLength} pattern={f.pattern}/>:<Input name={f.key} value={fields[f.key]??''} onChange={e=>setFields(old=>({...old,[f.key]:e.target.value}))} required={f.required} pattern={f.pattern} maxLength={f.maxLength}/>}</Field>)}
 </div>{changed&&<p className="note">保存后关联应用用户需重新认证；原有账号、身份绑定及人工授权不变。</p>}
 <FormButtons busy={actions.busy} label={p?'保存':'创建提供方'} cancel={close}/></Form></Panel>
}
