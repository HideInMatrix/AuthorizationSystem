import {ViewState} from '../components/view-state'
import {TaskLayout,Inspector} from '../components/task-layout'
import {TableRow,TableCell} from '../components/ui/table'
import {useEffect,useRef,useState} from 'react'
import {api,useData} from '../lib/api'
import type {AuthProvider,App,AuthenticationCapabilities,AdapterDescriptor} from '../lib/types'
import {ActionGroup,InlineAction,DataState,Table,Status,Id,Input,Select,SelectItem,Field,Form,FormButtons,CreateButton,Refresh,useActions,value} from '../components/layout'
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
   {secret===null?<><span className="mono">••••••••</span> <InlineAction type="button" disabled={busy} onClick={()=>void reveal()}>{busy?'读取中…':'查看 Secret'}</InlineAction></>:<><code className="block break-all select-all" aria-label="平台 Secret">{secret}</code><div className="toolbar"><InlineAction type="button" onClick={()=>{generation.current++;setSecret(null);setError('')}}>隐藏 Secret</InlineAction><InlineAction type="button" onClick={()=>{if(!navigator.clipboard){setError('当前环境不支持自动复制，请手动选中密钥复制。');return}void navigator.clipboard.writeText(secret).then(()=>setError('已复制')).catch(()=>setError('复制失败，请手动选中密钥复制。'))}}>复制</InlineAction></div><small className="note">30 秒后自动隐藏</small></>}
   {error&&<small role="status" className="block note">{error}</small>}
 </div>
}
export function AuthProvidersPage(){
 const load=useData<AuthProvider[]>('/admin/auth-providers'),apps=useData<App[]>('/admin/applications'),actions=useActions(),capabilities=useData<AuthenticationCapabilities>('/admin/authentication-capabilities')
 const [creating,setCreating]=useState(false),[editing,setEditing]=useState<string|null>(null),[selected,setSelected]=useState<string|null>(null),[query,setQuery]=useState('')
 const provider=load.data?.find(p=>p.id===(editing??selected))
 const close=()=>{setCreating(false);setEditing(null);setSelected(null)}
 const label=(p:AuthProvider)=>capabilities.data?.providers.find(a=>a.kind===p.kind)?.label??p.kind
 const associated=(p:AuthProvider)=>p.applicationIds?.map(id=>apps.data?.find(a=>a.id===id)?.name??id)??[]
 async function toggle(p:AuthProvider){if(await actions.confirm(p.enabled?'停用会阻止所有关联应用使用该提供方进行新登录，继续？':'启用此提供方？'))void actions.run(async()=>{await api('/admin/auth-providers/'+p.id,'PATCH',{enabled:!p.enabled});load.reload()})}
 async function remove(p:AuthProvider){if(await actions.confirm('删除已停用且未关联的提供方？'))void actions.run(async()=>{await api('/admin/auth-providers/'+p.id,'DELETE');close();load.reload()})}
 return <>
 <TaskLayout list={<><div className="task-toolbar"><Input leadingIcon="search" aria-label="搜索提供方" placeholder="搜索提供方名称、渠道或 ID" value={query} onChange={e=>setQuery(e.target.value)}/><ActionGroup className="task-toolbar-actions"><Refresh onClick={()=>{load.reload();apps.reload();capabilities.reload()}}/><CreateButton label="新建提供方" onClick={()=>{close();setCreating(true)}}/></ActionGroup></div><div className="task-table"><DataState load={load} empty="暂无登录提供方，请先新建。">{rows=>{const visible=rows.filter(p=>[p.name,label(p),p.id,p.appId].some(v=>v.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase())));return visible.length?<Table className="provider-table" headers={['提供方','渠道','关联应用','状态','操作']}>{visible.map(p=><TableRow key={p.id} data-state={selected===p.id||editing===p.id?'selected':undefined}><TableCell><InlineAction onClick={()=>{close();setSelected(p.id)}}>{p.name}</InlineAction><span className="row-secondary"><Id value={p.id}/></span></TableCell><TableCell>{label(p)}</TableCell><TableCell>{associated(p).length} 个应用</TableCell><TableCell><Status value={p.enabled}/></TableCell><TableCell><InlineAction onClick={()=>{close();setSelected(p.id)}}>详情</InlineAction></TableCell></TableRow>)}</Table>:<ViewState message="暂无匹配提供方"/>}}</DataState></div>{capabilities.error&&<p className="note danger-text">认证能力加载失败：{capabilities.error}</p>}</>}
 detail={(creating||editing&&provider)&&capabilities.data?<ProviderEditor key={editing??'new'} provider={editing?provider:undefined} descriptors={capabilities.data.providers} close={close} reload={load.reload}/>:selected&&provider?<Inspector title={provider.name} description={label(provider)} close={close}><div className="action-row"><Status value={provider.enabled}/><InlineAction onClick={()=>setEditing(provider.id)}>编辑</InlineAction></div><dl className="kv"><dt>提供方 ID</dt><dd><Id value={provider.id}/></dd><dt>平台 AppID / CorpID</dt><dd className="break-all">{provider.appId}</dd>{provider.agentId&&<><dt>AgentID</dt><dd>{provider.agentId}</dd></>}{provider.unionScope&&<><dt>开放平台</dt><dd>{provider.unionScope}</dd></>}</dl><section className="inspector-section"><h3 className="subheading">平台凭证</h3><SecretViewer key={provider.id+':'+provider.kind+':'+provider.appId+':'+provider.agentId} id={provider.id}/><p className="note mt-2">共享密钥仅在此处按需读取；关联应用无需重复配置。</p></section><section className="inspector-section"><h3 className="subheading">关联应用 · {associated(provider).length}</h3>{associated(provider).length?<div className="flex flex-col gap-2">{associated(provider).map((name,i)=><span key={i}>{name}</span>)}</div>:<p className="note">未关联应用</p>}</section><section className="inspector-section"><h3 className="subheading">状态与危险操作</h3><p className="note mb-3">停用将影响所有关联应用的新登录；删除前必须解除关联。</p><div className="toolbar"><InlineAction danger={provider.enabled} onClick={()=>void toggle(provider)}>{provider.enabled?'停用':'启用'}</InlineAction><InlineAction danger disabled={provider.enabled||!!provider.applicationIds?.length} onClick={()=>void remove(provider)}>删除</InlineAction></div></section></Inspector>:undefined}/>
 </>
}
function ProviderEditor({provider:p,descriptors,close,reload}:{provider?:AuthProvider;descriptors:AdapterDescriptor[];close:()=>void;reload:()=>void}){
 const [kind,setKind]=useState(p?.kind??descriptors.find(d=>d.kind==='wechat_web')?.kind??descriptors[0]?.kind??''),actions=useActions()
 const descriptor=descriptors.find(d=>d.kind===kind)
 const [fields,setFields]=useState<Record<string,string>>(()=>p?{appId:p.appId,agentId:p.agentId??'',unionScope:p.unionScope??'',...p.options}:{})
 const namespaceChanged=!!p&&(kind!==p.kind||(fields.appId??'').trim()!==p.appId)
 if(!descriptor)return <p className="note">没有可用的认证适配器。</p>
 const publicOptions=Object.fromEntries(descriptor.fields.filter(f=>!f.secret&&!['appId','agentId','unionScope','secret'].includes(f.key)).map(f=>[f.key,fields[f.key]??'']))
 const changed=!!p&&(namespaceChanged||(fields.agentId?.trim()||null)!==p.agentId||(fields.unionScope?.trim()||null)!==p.unionScope||JSON.stringify(publicOptions)!==JSON.stringify(p.options??{}))
 return <Inspector title={p?'编辑 · '+p.name:'新建登录提供方'} description={p?'保留提供方 ID 和应用关联（'+(p.applicationIds?.length??0)+' 个）。':undefined} close={close}><Form onSubmit={data=>actions.run(async()=>{
   const secret=value(data,'secret'),options={...publicOptions}
   for(const f of descriptor.fields)if(f.secret&&f.key!=='secret'&&value(data,f.key))options[f.key]=value(data,f.key)
   const changedOptions=Object.keys(options).some(k=>options[k]!==p?.options?.[k])
   const reconfigured=changed||changedOptions
   if(p&&reconfigured&&!await actions.confirm('修改平台标识或配置将撤销关联应用当前的认证凭证及相关自动授权；已有人员和身份绑定保留。确认保存？'))return false
   if(p&&!reconfigured&&secret&&!await actions.confirm('轮换平台 Secret 将影响全部关联应用，继续？'))return false
   const body={name:value(data,'name'),kind,appId:(fields.appId??'').trim(),agentId:descriptor.fields.some(f=>f.key==='agentId')?(fields.agentId??'').trim():null,unionScope:descriptor.fields.some(f=>f.key==='unionScope')?fields.unionScope?.trim()||null:null,options,...(secret?{secret}:{}),...(p&&reconfigured?{confirmReconfigure:true}:{})}
   await api(p?'/admin/auth-providers/'+p.id:'/admin/auth-providers',p?'PATCH':'POST',body)
   close();reload()
 })}><div className="form-grid">
 <Field label="提供方名称"><Input name="name" defaultValue={p?.name??''} required maxLength={100}/></Field>
 <Field label="登录渠道"><Select name="kind" value={kind} onValueChange={v=>{setKind(v);setFields({appId:fields.appId??''})}}>{descriptors.map(d=><SelectItem key={d.kind} value={d.kind}>{d.label}</SelectItem>)}</Select></Field>
 {descriptor.fields.map(f=><Field key={kind+':'+f.key} label={f.label} help={f.secret&&p&&!namespaceChanged?'留空保留原密钥。':f.help}>{f.secret?<Input name={f.key} type="password" autoComplete="new-password" required={f.required&&(!p||namespaceChanged)} maxLength={f.maxLength} pattern={f.pattern}/>:<Input name={f.key} value={fields[f.key]??''} onChange={e=>setFields(old=>({...old,[f.key]:e.target.value}))} required={f.required} pattern={f.pattern} maxLength={f.maxLength}/>}</Field>)}
 </div>{changed&&<p className="note">保存后关联应用用户需重新认证；原有账号、身份绑定及人工授权不变。</p>}
 <FormButtons busy={actions.busy} label={p?'保存':'创建提供方'} cancel={close}/></Form></Inspector>
}
