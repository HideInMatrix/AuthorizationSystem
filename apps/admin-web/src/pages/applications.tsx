import {useEffect,useRef,useState} from 'react'
import {grantLabel,methodLabel,sourceName} from '../components/registration'
import {providerLabels} from './auth-providers'
import {Button} from '../components/ui/button'
import {api,useData} from '../lib/api'
import type {ApplicationMembership,App,AppDetail,AuthProvider,Me,Organization,ChannelPolicy,LoginChannel,Field as FieldDef} from '../lib/types'
import {PageTitle,Panel,DataState,Table,Status,Id,Input,Select,Textarea,Field,Check,Form,FormButtons,CreateButton,Refresh,useActions,value,checked,Pagination,fmt} from '../components/layout'
export function ApplicationsPage({me}:{me:Me}){
  const load=useData<App[]>('/admin/applications'),[selected,setSelected]=useState<string|null>(null),[creating,setCreating]=useState(false),[deleting,setDeleting]=useState<App|null>(null),[newPolicy,setNewPolicy]=useState<ChannelPolicy>(()=>defaultChannelPolicy()),actions=useActions()
  return <><PageTitle title="应用管理" description="独立配置每个应用的认证方式、注册、准入以及接口和字段权限。" action={<div className="toolbar"><Refresh onClick={load.reload}/><CreateButton label="登记应用" onClick={()=>{setNewPolicy(defaultChannelPolicy());setCreating(true);setSelected(null)}}/></div>}/>
  <Panel title="应用列表"><DataState load={load}>{rows=><Table headers={['应用名称','应用 ID','访问 URL','访问策略','注册','状态','操作']}>{rows.map(r=><tr key={r.id} className={selected===r.id?'selected':''}><td className="font-medium">{r.name}</td><td><Id value={r.id}/></td><td>{r.url?<a className="text-btn break-all" href={r.url} target="_blank" rel="noopener noreferrer">{r.url}</a>:"—"}</td><td>{r.accessPolicy==='auto'?'自动授权':r.accessPolicy==='authorized'?'指定授权':'认证后访问'}</td><td>{r.registrationPolicy==='open'?'开放':'关闭'}</td><td><Status value={r.status}/></td><td><div className="toolbar"><button className="text-btn" onClick={()=>{setSelected(r.id);setCreating(false)}}>配置</button><button className="text-btn danger-text" disabled={actions.busy} onClick={()=>setDeleting(r)}>删除</button></div></td></tr>)}</Table>}</DataState></Panel>
  {creating&&<Panel title="登记独立应用"><Form onSubmit={data=>actions.run(async()=>{const result=await api<App>('/admin/applications','POST',{name:value(data,'name'),url:value(data,'url')||null,registrationPolicy:value(data,'registrationPolicy'),accessPolicy:value(data,'accessPolicy'),returnIdentities:checked(data,'returnIdentities'),clientMode:value(data,'clientMode'),channelPolicy:newPolicy});setSelected(result.id);setCreating(false);load.reload()})}><div className="form-grid"><Field label="应用名称"><Input name="name" required/></Field><Field label="应用 URL" help="业务应用访问入口，与认证回调地址独立。"><Input name="url" type="url" placeholder="https://app.example.com"/></Field><PolicyFields/><Field label="客户端类型" help="默认自动生成服务端密钥；纯前端或原生客户端请选择公开客户端。"><Select name="clientMode" defaultValue="confidential"><option value="confidential">机密客户端（服务端）</option><option value="public">公开客户端（浏览器 / 原生应用）</option></Select></Field></div><div className="mt-4"><h3 className="subheading">初始登录渠道策略</h3><ChannelPolicyFields policy={newPolicy} onChange={setNewPolicy} available={['password','sso']}/><p className="note">企业微信专用应用请取消密码 / SSO 自动授权，并选择需要的企业微信渠道。登记后在认证接入关联提供方。</p></div><Check name="returnIdentities" label="UserInfo 返回身份及其组织节点"/><FormButtons busy={actions.busy} cancel={()=>setCreating(false)} label="登记应用"/></Form></Panel>}
  {selected&&<ApplicationDetail key={selected} id={selected} me={me} close={()=>setSelected(null)} onChange={load.reload} onDelete={setDeleting}/>}
  {deleting&&<DeleteApplication key={deleting.id} app={deleting} cancel={()=>setDeleting(null)} onDeleted={()=>{if(selected===deleting.id)setSelected(null);setDeleting(null);load.reload()}}/>}</>
}
function DeleteApplication({app,cancel,onDeleted}:{app:App;cancel:()=>void;onDeleted:()=>void}){
  const [confirmName,setConfirmName]=useState(''),actions=useActions()
  return <Panel title="危险操作 · 删除应用" description={app.name}>
    <p className="note danger-text">此操作不可恢复。将撤销应用凭证、授权记录、准入权限、接口及字段权限，并解除第三方认证提供方关联。不会删除人员、账号、组织、全局认证提供方或历史审计记录。</p>
    <Form onSubmit={()=>actions.run(async()=>{await api('/admin/applications/'+app.id,'DELETE',{confirmName});onDeleted()},'应用已删除，认证凭证已撤销')}>
      <Field label="输入完整应用名称以确认删除"><Input name="confirmName" value={confirmName} onChange={e=>setConfirmName(e.target.value)} required autoComplete="off"/></Field>
      <div className="toolbar"><Button type="button" className="secondary" onClick={cancel} disabled={actions.busy}>取消</Button><Button type="submit" variant="destructive" disabled={actions.busy||confirmName!==app.name}>确认删除应用</Button></div>
    </Form>
  </Panel>
}
function PolicyFields({app}:{app?:App}){return <><Field label="注册策略" help="开放注册需授予邮箱及必填字段写权限；具体允许注册的渠道在认证接入中设置。"><Select name="registrationPolicy" defaultValue={app?.registrationPolicy??'closed'}><option value="closed">关闭注册</option><option value="open">开放注册</option></Select></Field><Field label="应用准入" help="自动授权：通过指定渠道验证后加入应用，个人禁止优先。登录和自动加入渠道分别在认证接入中设置。"><Select name="accessPolicy" defaultValue={app?.accessPolicy??'auto'}><option value="auto">自动授权（推荐）</option><option value="authorized">指定授权</option><option value="authenticated">认证后访问</option></Select></Field></>}
function ApplicationDetail({id,me,close,onChange,onDelete}:{id:string;me:Me;close:()=>void;onChange:()=>void;onDelete:(app:App)=>void}){
  const load=useData<AppDetail>('/admin/applications/'+id),[tab,setTab]=useState('basic'),actions=useActions()
  const path='/admin/applications/'+id
  return <Panel title={load.data?.name??'应用详情'} description={id} action={<div className="toolbar">{load.data&&<Button variant="destructive" onClick={()=>onDelete(load.data!)}>删除应用</Button>}<Button className="secondary" onClick={close}>关闭</Button></div>}><div className="segment">{[['basic','基本设置'],['protocol','认证接入'],['admission','应用准入'],['members','授权人员'],['api','接口权限'],['fields','字段权限']].map(([key,label])=><button key={key} onClick={()=>setTab(key)} className={tab===key?'selected':''}>{label}</button>)}</div>
  <DataState load={load}>{app=>tab==='basic'?<Form key={app.name+app.status+app.url} onSubmit={data=>actions.run(async()=>{await api(path,'PATCH',{name:value(data,'name'),url:value(data,'url')||null,status:value(data,'status'),registrationPolicy:value(data,'registrationPolicy'),accessPolicy:value(data,'accessPolicy'),returnIdentities:checked(data,'returnIdentities')});load.reload();onChange()})}><div className="form-grid"><Field label="应用名称"><Input name="name" required defaultValue={app.name}/></Field><Field label="应用 URL" help="业务应用访问入口，与认证回调地址独立。"><Input name="url" type="url" defaultValue={app.url??""}/></Field><Field label="应用状态"><Select name="status" defaultValue={app.status}><option value="active">启用</option><option value="disabled">停用</option></Select></Field><PolicyFields app={app}/></div><Check name="returnIdentities" label="登录 UserInfo 返回启用身份及其节点" defaultChecked={app.authConfig.returnIdentities}/><FormButtons busy={actions.busy}/></Form>:tab==='protocol'?<Protocol app={app} reload={load.reload}/>:tab==='admission'?<Admission app={app} reload={load.reload}/>:tab==='members'?<Members app={app}/>:tab==='api'?<Form onSubmit={data=>actions.run(async()=>{await api(path+'/api-grants','PUT',{operations:data.getAll('operation').map(String)});load.reload()})}><p className="note">未勾选的操作默认拒绝；已授予操作当前适用于集团范围，不以应用准入组织限制 API 数据。账号注册仅允许受信服务端应用，在其独立核验人员后调用。</p><div className="check-grid">{me.operations.map(code=><Check key={code} name="operation" value={code} label={operationNames[code]??code} defaultChecked={app.grants.operations.includes(code)}/>)}</div><FormButtons busy={actions.busy}/></Form>:<FieldGrants app={app} reload={load.reload}/>}</DataState></Panel>
}
const operationNames:Record<string,string>={'person.create':'创建/匹配人员','person.list':'查询人员列表','person.read':'读取人员详情','person.update':'修改人员','person.field.read':'读取字段配置','organization.list':'查询组织树','organization.read':'读取组织节点','membership.read':'查询组织归属','membership.add':'添加组织归属','membership.remove':'解除组织归属','identity.type.read':'查询身份类型','identity.read':'查询人员身份','identity.add':'添加人员身份','identity.remove':'移除人员身份','relation.type.read':'查询关系类型','relation.read':'查询人员关系','relation.create':'建立人员关系','relation.remove':'解除人员关系','account.register':'已核验人员的账号注册（高权限）'}
function ApplicationSecret({app}:{app:AppDetail}){
  const [secret,setSecret]=useState<string|null>(null),actions=useActions(),generation=useRef(0)
  useEffect(()=>{
    const hide=()=>{if(document.visibilityState==='hidden'){generation.current++;setSecret(null)}}
    document.addEventListener('visibilitychange',hide)
    return()=>{generation.current++;document.removeEventListener('visibilitychange',hide)}
  },[])
  useEffect(()=>{if(secret===null)return;const timer=setTimeout(()=>setSecret(null),30000);return()=>clearTimeout(timer)},[secret])
  const path='/admin/applications/'+app.id+'/secret'
  async function request(rotate:boolean){
    if(rotate&&window.prompt('重新生成会立即使旧密钥及相关授权凭证失效，业务服务必须更新配置。请输入完整应用名称确认：')!==app.name)return
    const request=++generation.current
    setSecret(null)
    await actions.run(async()=>{
      const result=await api<{secret:string}>(path+(rotate?'/rotate':''),'POST',rotate?{confirmName:app.name}:undefined)
      if(request===generation.current&&document.visibilityState!=='hidden')setSecret(result.secret)
    },rotate?'密钥已重新生成，旧密钥已失效':'已读取密钥')
  }
  return <div className="mb-4"><h3 className="subheading">应用凭证</h3><dl className="kv mb-3"><dt>Client ID</dt><dd><Id value={app.id}/></dd><dt>Client Secret</dt><dd>{app.oidc?.hasSecret?'已自动生成':'无（公开客户端或未配置）'}</dd></dl>
    {app.oidc?.hasSecret&&<><div className="secret"><code className="block break-all select-all" aria-label="应用 Secret">{secret??'••••••••••••••••'}</code><div className="toolbar mt-2">{secret===null?<Button className="secondary" disabled={actions.busy} onClick={()=>void request(false)}>查看密钥</Button>:<><Button className="secondary" onClick={()=>{generation.current++;setSecret(null)}}>隐藏密钥</Button><Button className="secondary" onClick={()=>void actions.run(()=>navigator.clipboard.writeText(secret),'已复制')}>复制密钥</Button></>}<Button variant="destructive" disabled={actions.busy} onClick={()=>void request(true)}>重新生成密钥</Button></div><p className="note mt-2">明文 30 秒自动隐藏；查看与重新生成均记录审计。</p></div></>}
  </div>
}
const channelRows:[LoginChannel,string][]=[['password','邮箱 / 密码'],['wecom_web','企业微信 PC 扫码'],['wecom_workbench','企业微信工作台免登'],['wechat_web','微信网页扫码'],['wechat_mini','微信小程序'],['sso','统一 SSO 会话']]
function defaultChannelPolicy():ChannelPolicy{return {login:['password','sso'],registration:['password'],autoGrant:['password','sso']}}
function ChannelPolicyFields({policy,onChange,available}:{policy:ChannelPolicy;onChange:(value:ChannelPolicy)=>void;available:LoginChannel[]}){
 const change=(column:keyof ChannelPolicy,channel:LoginChannel,on:boolean)=>{
   if(column==='registration'&&channel==='sso')return
   if(column==='login'&&!on){onChange({login:policy.login.filter(c=>c!==channel),registration:policy.registration.filter(c=>c!==channel),autoGrant:policy.autoGrant.filter(c=>c!==channel)});return}
   onChange({...policy,[column]:on?[...policy[column],channel]:policy[column].filter(c=>c!==channel)})
 }
 return <Table headers={['认证渠道','提供方状态','允许登录','允许注册','允许自动授权']}>{channelRows.map(([channel,label])=><tr key={channel}><td>{label}</td><td>{channel==='password'||channel==='sso'?'系统内置':available.includes(channel)?'已关联并启用':'待关联 / 启用'}</td><td><Check aria-label={label+'允许登录'} label="允许" checked={policy.login.includes(channel)} onChange={e=>change('login',channel,e.target.checked)}/></td><td>{channel==='sso'?'—':<Check aria-label={label+'允许注册'} label="允许" disabled={!policy.login.includes(channel)} checked={policy.registration.includes(channel)} onChange={e=>change('registration',channel,e.target.checked)}/>}</td><td><Check aria-label={label+'允许自动授权'} label="允许" disabled={!policy.login.includes(channel)} checked={policy.autoGrant.includes(channel)} onChange={e=>change('autoGrant',channel,e.target.checked)}/></td></tr>)}</Table>
}
function RegistrationReadiness({app}:{app:AppDetail}){
  const fields=app.registrationFields
  const channels=channelRows.filter(([channel])=>channel!=='sso').map(([channel,label])=>{
    const configured=app.channels.policy.registration.includes(channel as Exclude<LoginChannel,'sso'>)
    const reason=app.status!=='active'?'应用已停用':app.registrationPolicy!=='open'?'基本设置未开放注册':!configured?'渠道未允许注册':!app.channels.available.includes(channel)?'提供方未关联或停用':channel==='wecom_workbench'&&!app.workbenchDirect?'工作台免登协议未就绪':!fields?.ready?'注册字段未就绪':'注册策略与字段已就绪'
    return {channel,label,reason}
  })
  return <div className="mb-4 rounded border p-3"><h3 className="subheading">自主注册配置检查</h3><p className="note mb-2">下列为已保存配置的检查结果，不代表第三方平台真机认证或应用准入已通过。</p><Table headers={['注册渠道','当前配置状态']}>{channels.map(c=><tr key={c.channel}><td>{c.label}</td><td>{c.reason}</td></tr>)}</Table>{fields&&!fields.emailConfigured&&<p className="note danger-text mt-2">邮箱必须是启用且唯一的文本字段，请检查基础配置。</p>}{fields?.missingWriteFields.length>0&&<p className="note danger-text mt-2">请在「字段权限」开启写入：{fields.missingWriteFields.map(f=>f.name+'（'+f.code+'）').join('、')}。</p>}<p className="note mt-2">注册与自动授权独立，若希望新用户注册后直接进入应用，还需配置适当的准入策略。</p></div>
}
function ChannelPolicyEditor({app,reload}:{app:AppDetail;reload:()=>void}){
 const actions=useActions(),[policy,setPolicy]=useState<ChannelPolicy>(app.channels.policy)
 return <div className="mb-6 border-b pb-4"><h3 className="subheading">登录、注册与自动授权渠道</h3>
 <p className="note mb-3">{app.channels.explicit?'已启用独立渠道配置。':'尚未保存独立渠道配置，当前显示兼容默认值：关联第三方后仅第三方渠道可自主注册和自动加入。保存后按下表独立执行。'}</p>
 <p className="note mb-3">开放注册和自动授权总开关仍由基本设置控制。已有授权人员可以用任何允许的登录方式进入，关闭自动授权渠道只限制未来自动加入，不撤销原授权。个人禁止始终优先。</p>
 <Form onSubmit={()=>actions.run(async()=>{if(!policy.login.length)throw Error('至少选择一种登录方式');if(!window.confirm('保存独立渠道策略会撤销本应用现有协议凭证及未完成的认证请求，但保留已获得的应用授权。继续？'))return;await api('/admin/applications/'+app.id,'PATCH',{channelPolicy:policy});reload()},'渠道配置已保存')}>
 <ChannelPolicyFields policy={policy} onChange={setPolicy} available={app.channels.available}/>
 <p className="note mb-3">允许注册或自动授权必须同时允许该登录渠道。第三方渠道还需关联有效提供方、满足 HTTPS 及客户端类型要求；启用密码或 SSO 自动授权意味着其他已验证的统一人员也可自行加入，请按应用安全要求选择。</p>
 <FormButtons busy={actions.busy} label="保存渠道策略"/></Form><p className="note mt-3">企业微信工作台：{app.workbenchDirect?'主动免登协议已就绪':'主动免登尚未就绪'}。业务应用直接发起 OIDC 请求，企业微信主页由业务开发者提供；中心只登记精确 HTTPS 回调。</p></div>
}
function Protocol({app,reload}:{app:AppDetail;reload:()=>void}){
  const actions=useActions(),catalog=useData<AuthProvider[]>('/admin/auth-providers'),path='/admin/applications/'+app.id
  return <><RegistrationReadiness app={app}/><ChannelPolicyEditor key={JSON.stringify(app.channels)} app={app} reload={reload}/><div className="detail-grid"><div><ApplicationSecret app={app}/><h3 className="subheading">OAuth / OIDC 配置</h3>
    <Form onSubmit={data=>actions.run(async()=>{const mode=value(data,'mode');if(app.oidc&&mode!==app.oidc.mode&&!window.confirm('切换客户端类型会撤销已有协议凭证；切换为公开客户端将清除密钥。继续？'))return;await api(path+'/oidc','PUT',{mode,redirectUris:value(data,'redirectUris').split('\n').map(s=>s.trim()).filter(Boolean)});reload()},'协议配置已保存')}><Field label="客户端类型"><Select name="mode" defaultValue={app.oidc?.mode??'confidential'}><option value="public">公开客户端（浏览器 / 原生应用）</option><option value="confidential">机密客户端（服务端）</option></Select></Field><Field label="精确回调地址" help="每行一个；修改回调不会重新生成密钥，但会撤销原有协议授权。"><Textarea name="redirectUris" defaultValue={app.oidc?.redirectUris.join('\n')} placeholder="https://app.example.com/callback"/></Field><FormButtons busy={actions.busy} label="保存协议配置"/></Form>
  </div><div><h3 className="subheading">第三方登录提供方</h3><p className="note mb-3">平台凭证在认证管理统一配置。每个应用每个渠道最多关联一个提供方；解除关联不影响其他应用。</p><p className="note mb-3">关联提供方仅提供平台验证能力，登录、注册和自动授权由上方渠道策略单独控制。</p><Table headers={['提供方','渠道','状态','操作']}>{app.externalProviders.map(p=><tr key={p.id}><td>{p.name}</td><td>{providerLabels[p.kind]}</td><td><Status value={p.enabled}/></td><td><button className="text-btn danger-text" onClick={()=>{if(window.confirm('解除本应用与该提供方的关联？'))void actions.run(async()=>{await api(path+'/auth-providers/'+p.id,'PUT',{allowed:false});reload()})}}>解除关联</button></td></tr>)}</Table>
    {app.oidc?<Form className="mt-4" onSubmit={data=>actions.run(async()=>{await api(path+'/auth-providers/'+value(data,'providerId'),'PUT',{allowed:true});reload()})}><Field label="关联全局提供方"><Select name="providerId" required><option value="">选择提供方</option>{catalog.data?.filter(p=>p.enabled&&!app.externalProviders.some(q=>q.kind===p.kind)).map(p=><option key={p.id} value={p.id}>{p.name} · {providerLabels[p.kind]}</option>)}</Select></Field>{catalog.error&&<p className="note">{catalog.error}</p>}<FormButtons busy={actions.busy} label="关联提供方"/></Form>:<p className="note">请先保存 OAuth / OIDC 客户端配置。</p>}<a href="#auth-providers" className="text-btn">前往认证管理</a></div></div>
    </>
}
function Admission({app,reload}:{app:AppDetail;reload:()=>void}){
  const orgs=useData<Organization[]>('/admin/organizations'),actions=useActions(),path='/admin/applications/'+app.id
  return <div className="detail-grid"><div><h3 className="subheading">组织节点允许</h3><p className="note mb-3">授权自动向下级继承，人员绑定多个节点时任一有效授权即可。</p><Table headers={['已授权组织','操作']}>{app.grants.organizations.map(id=><tr key={id}><td>{orgs.data?.find(o=>o.id===id)?.name??id}</td><td><button className="text-btn danger-text" onClick={()=>{if(window.confirm('撤销此组织授权？'))void actions.run(async()=>{await api(path+'/organization-grants/'+id,'PUT',{allowed:false});reload()})}}>撤销</button></td></tr>)}</Table>
  <Form className="mt-3" onSubmit={data=>actions.run(async()=>{await api(path+'/organization-grants/'+value(data,'org'),'PUT',{allowed:true});reload()})}><Field label="添加授权组织"><Select name="org" required><option value="">选择节点</option>{orgs.data?.map(o=><option key={o.id} value={o.id}>{o.name}</option>)}</Select></Field><FormButtons busy={actions.busy} label="授权"/></Form></div><div><h3 className="subheading">个人例外</h3><p className="note mb-3">个人禁止优先于组织、自动及认证后访问规则；恢复默认重新计算授权。</p><Table headers={['人员 ID','决策','操作']}>{app.grants.persons.map(p=><tr key={p.personId}><td><Id value={p.personId}/></td><td><Status value={p.decision}/></td><td><button className="text-btn" onClick={()=>void actions.run(async()=>{await api(path+'/person-grants/'+p.personId,'PUT',{decision:'default'});reload()})}>恢复默认</button></td></tr>)}</Table><Form className="mt-3" onSubmit={data=>actions.run(async()=>{await api(path+'/person-grants/'+value(data,'person'),'PUT',{decision:value(data,'decision')});reload()})}><Field label="人员 ID"><Input name="person" required pattern="[1-9][0-9]*"/></Field><Field label="准入决策"><Select name="decision"><option value="allow">允许</option><option value="deny">禁止</option><option value="default">默认</option></Select></Field><FormButtons busy={actions.busy} label="设置个人授权"/></Form></div></div>
}
function FieldGrants({app,reload}:{app:AppDetail;reload:()=>void}){
  const fields=useData<FieldDef[]>('/admin/person-fields'),actions=useActions()
  return <DataState load={fields}>{rows=><Form onSubmit={data=>actions.run(async()=>{await api('/admin/applications/'+app.id+'/field-grants','PUT',{fields:rows.map(f=>({fieldId:f.id,canRead:checked(data,'read_'+f.id),canWrite:checked(data,'write_'+f.id)})).filter(g=>g.canRead||g.canWrite)});reload()})}><p className="note">新增字段默认不开放。写权限不等于读权限；停用字段不会返回给应用。</p><Table headers={['字段','编码','启用','允许读取','允许修改']}>{rows.map(f=><tr key={f.id}><td>{f.name}</td><td className="mono">{f.code}</td><td><Status value={f.enabled}/></td><td><Check name={'read_'+f.id} label="读取" defaultChecked={app.grants.fields.find(g=>g.fieldId===f.id)?.canRead??false}/></td><td><Check name={'write_'+f.id} label="修改" defaultChecked={app.grants.fields.find(g=>g.fieldId===f.id)?.canWrite??false}/></td></tr>)}</Table><FormButtons busy={actions.busy}/></Form>}</DataState>
}

function Members({app}:{app:AppDetail}){
 const [page,setPage]=useState(1),[filter,setFilter]=useState('all'),path='/admin/applications/'+app.id,load=useData<{items:ApplicationMembership[]}>(path+'/members?page='+page+'&pageSize=20&filter='+filter),actions=useActions()
 async function change(personId:string,decision:'deny'|'default'|'allow'){
   if(decision==='deny'&&!window.confirm('禁止该人员访问本应用？再次登录不会自动恢复。'))return
   await actions.run(async()=>{await api(path+'/person-grants/'+personId,'PUT',{decision});load.reload()})
 }
 return <><p className="note mb-3">展示实际准入、自动授权记录及本应用注册人员；个人禁止优先。恢复默认按当前策略重新计算。</p><div className="toolbar mb-3"><Select aria-label="授权人员筛选" value={filter} onChange={e=>{setFilter(e.target.value);setPage(1)}}><option value="all">全部相关人员</option><option value="registered">本应用注册</option><option value="allowed">允许访问</option><option value="denied">禁止 / 暂不可访问</option></Select><Refresh onClick={load.reload}/></div><DataState load={load}>{data=><Table headers={['姓名 / 人员 ID','注册来源','授权来源','授权时间','实际状态','操作']}>{data.items.map(r=><tr key={r.personId}><td>{r.name||'未填写姓名'}<div><Id value={r.personId}/></div></td><td>{sourceName(r.registeredSource)}<div className="note">{methodLabel(r.registrationMethod)} · {fmt(r.registeredAt)}</div></td><td>{grantLabel(r.source,r.autoSource)}{r.autoSource&&r.source!=='automatic'&&<div className="note">{grantLabel('automatic',r.autoSource)}</div>}</td><td>{fmt(r.grantAt)}</td><td><Status value={r.decision==='allowed'?'allow':r.decision==='disabled'?'disabled':'deny'}/></td><td><div className="toolbar">{r.manualDecision==='deny'?<button className="text-btn" disabled={actions.busy} onClick={()=>void change(r.personId,'default')}>恢复访问规则</button>:<button className="text-btn danger-text" disabled={actions.busy} onClick={()=>void change(r.personId,'deny')}>禁止访问</button>}{r.decision!=='allowed'&&r.manualDecision!=='deny'&&<button className="text-btn" disabled={actions.busy} onClick={()=>void change(r.personId,'allow')}>人工允许</button>}</div></td></tr>)}</Table>}</DataState><Pagination page={page} setPage={setPage} hasMore={(load.data?.items.length??0)===20}/></>
}
