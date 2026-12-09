import {ViewState} from '../components/view-state'
import {fieldRevision,grantRevision} from '../lib/field-revision'
import {CenterApplicationConfig} from './center-application-config'
import {ApplicationAuthenticationCards} from '../components/application-authentication-cards'
import {ChannelPolicyFields,registrationSettings} from '../components/application-channel-policy'
import {Card,CardHeader,CardTitle,CardContent,CardFooter} from '../components/ui/card'
import './application-editor.css'
import {TaskLayout,Inspector,SettingsLayout} from '../components/task-layout'
import {useWorkspaceView} from '../components/workspace-shell'
import {TableRow,TableCell} from '../components/ui/table'
import {useEffect,useRef,useState,useMemo,lazy,Suspense} from 'react'
import {Search,RefreshCw,MoreHorizontal,ExternalLink,Settings2,Trash2,ArrowLeft} from 'lucide-react'
import {DropdownMenu,DropdownMenuTrigger,DropdownMenuContent,DropdownMenuItem,DropdownMenuSeparator} from '../components/ui/dropdown-menu'
import {AlertDialog,AlertDialogContent,AlertDialogTitle,AlertDialogDescription,AlertDialogCancel,AlertDialogAction} from '../components/ui/alert-dialog'
import {Tabs,TabsList,TabsTrigger,TabsContent} from '../components/ui/tabs'
import {grantLabel,methodLabel,sourceName} from '../components/registration'
import {Button} from '../components/ui/button'
import {api,useData} from '../lib/api'
import type {ApplicationMembership,ApplicationListItem,App,AppDetail,Me,Organization,ChannelPolicy,AuthenticationCapabilities,ChannelDescriptor,Field as FieldDef} from '../lib/types'
import {DetailHeading,Panel,SectionHeading,InlineAction,ActionGroup,DataState,Table,Status,Id,Input,Select,SelectItem,Textarea,Field,Check,Form,FormButtons,CreateButton,Refresh,useActions,value,checked,Pagination,fmt} from '../components/layout'
const OrganizationTreePicker=lazy(()=>import('../components/organization-tree-picker').then(m=>({default:m.OrganizationTreePicker})))
const PAGE_SIZE=10
const protocolLabel=(id:string,descriptors:ChannelDescriptor[])=>id==='oidc'?'OIDC':descriptors.find(c=>c.id===id)?.label??id
function listStatus(row:ApplicationListItem){return row.status==='disabled'?'disabled':row.configurationReady?'active':'pending'}

export function ApplicationsPage({me}:{me:Me}){
  const capabilities=useData<AuthenticationCapabilities>('/admin/authentication-capabilities'),load=useData<ApplicationListItem[]>('/admin/applications')
  const [selected,setSelected]=useState<string|null>(null),[preview,setPreview]=useState<string|null>(null),[creating,setCreating]=useState(false),[deleting,setDeleting]=useState<App|null>(null)
  useWorkspaceView(selected??(creating?'create':'list'))
  const actions=useActions()
  const [tab,setTab]=useState('all'),[query,setQuery]=useState(''),[protocol,setProtocol]=useState('all'),[status,setStatus]=useState('all'),[page,setPage]=useState(1)
  const rows=load.data??[],descriptors=capabilities.data?.channels??[]
  const protocolOptions=Array.from(new Set(rows.flatMap(row=>row.protocols))).sort()
  const filtered=useMemo(()=>rows.filter(row=>{
    const search=query.trim().toLocaleLowerCase()
    return (tab!=='pending'||listStatus(row)==='pending')&&(!search||row.name.toLocaleLowerCase().includes(search)||row.id.includes(search))&&(protocol==='all'||(protocol==='none'?row.protocols.length===0:row.protocols.includes(protocol)))&&(status==='all'||listStatus(row)===status)
  }).sort((a,b)=>Number(b.system)-Number(a.system)||b.updatedAt.localeCompare(a.updatedAt)||b.id.localeCompare(a.id)),[rows,tab,query,protocol,status])
  const pages=Math.max(1,Math.ceil(filtered.length/PAGE_SIZE)),currentPage=Math.min(page,pages)
  const visible=filtered.slice((currentPage-1)*PAGE_SIZE,currentPage*PAGE_SIZE)
  const open=(id:string)=>{setPreview(null);setSelected(id);setCreating(false)}
  const inspected=rows.find(row=>row.id===preview)
  const resetFilters=()=>{setTab('all');setQuery('');setProtocol('all');setStatus('all');setPage(1)}
  const list=()=>setSelected(null)
  return <>
    {selected?<div key={'application:'+selected} data-slot="application-detail" data-application-id={selected}><ApplicationDetail id={selected} me={me} close={list} onChange={load.reload} onDelete={setDeleting}/></div>:creating?<><div className="task-toolbar"><Button variant="secondary" onClick={()=>setCreating(false)}><ArrowLeft size={16}/>返回应用列表</Button></div><DataState load={capabilities}>{catalog=><CreateApplicationForm capabilities={catalog} cancel={()=>setCreating(false)} onCreated={result=>{resetFilters();open(result.id);load.reload()}}/>}</DataState></>:<>
    <TaskLayout list={<section className="app-list" aria-label="应用列表">
      <Tabs value={tab} onValueChange={value=>{setTab(value);setPage(1);setStatus('all')}}><div className="app-list-toolbar"><TabsList aria-label="应用分类"><TabsTrigger value="all">全部应用</TabsTrigger><TabsTrigger value="pending">待配置</TabsTrigger></TabsList><CreateButton label="接入应用" onClick={()=>{setPreview(null);setCreating(true)}}/></div>
      <TabsContent value={tab}>
        <div className="list-filters">
          <Input leadingIcon="search" className="search-field" aria-label="搜索应用名称或 ID" placeholder="搜索应用名称或 ID" value={query} onChange={e=>{setQuery(e.target.value);setPage(1)}}/>
          <Select aria-label="认证协议筛选" value={protocol} onValueChange={v=>{setProtocol(v);setPage(1)}}><SelectItem value="all">协议：全部</SelectItem>{protocolOptions.map(id=><SelectItem key={id} value={id}>{protocolLabel(id,descriptors)}</SelectItem>)}<SelectItem value="none">未配置协议</SelectItem></Select>
          <Select aria-label="应用状态筛选" value={status} onValueChange={v=>{setStatus(v);setPage(1)}}><SelectItem value="all">状态：全部</SelectItem><SelectItem value="active">已启用</SelectItem><SelectItem value="pending">待配置</SelectItem><SelectItem value="disabled">已停用</SelectItem></Select>
          <ActionGroup><InlineAction aria-label="刷新应用" onClick={()=>{load.reload();capabilities.reload()}}><RefreshCw size={14} aria-hidden="true"/>刷新</InlineAction></ActionGroup>
        </div>
        {load.loading||load.error?<DataState load={load}>{()=>null}</DataState>:<>
          <Table className="app-table" headers={['应用名称','认证协议','状态','更新时间','操作']}>{visible.map(row=><TableRow key={row.id} data-state={preview===row.id?'selected':undefined}>
            <TableCell><ApplicationIdentity name={row.name} id={row.system?'内置应用 · authsys-admin':row.id} onOpen={()=>setPreview(row.id)}/></TableCell>
            <TableCell>{row.protocols.length?row.protocols.map(id=>protocolLabel(id,descriptors)).join(' / '):'—'}<span className="row-secondary">{row.clientMode==='confidential'?'机密客户端':row.clientMode==='public'?'公开客户端':'未登记客户端'}</span></TableCell>
            <TableCell><Status value={listStatus(row)}/></TableCell><TableCell><time dateTime={row.updatedAt} title="应用基本设置或客户端配置最近更新时间">{fmt(row.updatedAt)}</time></TableCell>
            <TableCell><DropdownMenu><DropdownMenuTrigger asChild><Button variant="ghost" size="icon" aria-label={'操作 '+row.name} title="应用操作"><MoreHorizontal size={18}/></Button></DropdownMenuTrigger><DropdownMenuContent><DropdownMenuItem onSelect={()=>open(row.id)}><Settings2 size={16}/>配置</DropdownMenuItem>{row.url&&<DropdownMenuItem onSelect={()=>window.open(row.url!,'_blank','noopener,noreferrer')}><ExternalLink size={16}/>打开应用</DropdownMenuItem>}{!row.system&&<><DropdownMenuSeparator/><DropdownMenuItem danger disabled={row.status!=='disabled'} onSelect={()=>setDeleting(row)}><Trash2 size={16}/>删除</DropdownMenuItem></>}</DropdownMenuContent></DropdownMenu></TableCell>
          </TableRow>)}</Table>
          {!visible.length&&<ViewState message={rows.length?'暂无匹配应用':'暂无应用'} action={rows.length>0&&<Button variant="outline" onClick={resetFilters}>清除筛选</Button>}/>}
          <Pagination page={currentPage} setPage={setPage} total={filtered.length} pageSize={PAGE_SIZE} unit="个应用"/>
          {filtered.length!==rows.length&&<p className="note">全部应用：{rows.length} 个</p>}
        </>}
      </TabsContent></Tabs>
      <p className="note">状态表示当前中心的登录协议配置，不代表第三方平台联调或业务系统运行状态。应用准入、注册与字段权限仍需独立配置。</p>
    </section>} detail={inspected?<Inspector title={inspected.name} description={inspected.system?'内置应用 · authsys-admin':inspected.id} close={()=>setPreview(null)}><div className="action-row"><Status value={listStatus(inspected)}/><Button onClick={()=>open(inspected.id)} aria-label={'配置 '+inspected.name}><Settings2 size={16}/>进入配置</Button></div><dl className="kv"><dt>应用地址</dt><dd>{inspected.url??'未设置'}</dd><dt>认证协议</dt><dd>{inspected.protocols.map(id=>protocolLabel(id,descriptors)).join(' / ')||'未配置'}</dd><dt>客户端类型</dt><dd>{inspected.clientMode==='confidential'?'机密客户端':inspected.clientMode==='public'?'公开客户端':'未登记'}</dd><dt>更新时间</dt><dd>{fmt(inspected.updatedAt)}</dd></dl><section className="inspector-section"><h3 className="subheading">接入与授权</h3><p className="note">认证、准入、注册及接口权限在独立配置页维护。此处用于快速查看应用状态。</p></section>{inspected.url&&<Button variant="outline" onClick={()=>window.open(inspected.url!,'_blank','noopener,noreferrer')}><ExternalLink size={16}/>打开应用</Button>}</Inspector>:undefined}/></>}
    {deleting&&<DeleteApplication key={deleting.id} app={deleting} cancel={()=>setDeleting(null)} onDeleted={()=>{if(selected===deleting.id)setSelected(null);setDeleting(null);load.reload()}}/>}
  </>
}
function DeleteApplication({app,cancel,onDeleted}:{app:App;cancel:()=>void;onDeleted:()=>void}){
  const [confirmName,setConfirmName]=useState(''),actions=useActions()
  return <AlertDialog open onOpenChange={open=>{if(!open&&!actions.busy)cancel()}}><AlertDialogContent>
    <AlertDialogTitle>删除应用 · {app.name}</AlertDialogTitle>
    <AlertDialogDescription>此操作不可恢复。将撤销该应用的凭证、授权记录、准入权限、接口及字段权限，并解除第三方认证提供方关联。不会删除人员、账号、组织、全局认证提供方或历史审计记录。</AlertDialogDescription>
    <Form onSubmit={()=>actions.run(async()=>{if(app.status!=='disabled'||confirmName!==app.name)return;await api('/admin/applications/'+app.id,'DELETE',{confirmName});onDeleted()},'应用已删除，认证凭证已撤销')}>
      <Field label="输入完整应用名称以确认删除"><Input name="confirmName" value={confirmName} onChange={e=>setConfirmName(e.target.value)} required autoComplete="off"/></Field>
      <div className="dialog-actions"><AlertDialogCancel asChild><Button type="button" variant="outline" disabled={actions.busy}>取消</Button></AlertDialogCancel><AlertDialogAction asChild><Button type="submit" variant="destructive" disabled={actions.busy||app.status!=='disabled'||confirmName!==app.name} onClick={e=>{e.preventDefault();e.currentTarget.form?.requestSubmit()}}>确认删除应用</Button></AlertDialogAction></div>
    </Form>
  </AlertDialogContent></AlertDialog>
}
// A single field definition for registration and editing. Client mode is
// changed later in protocol settings; app status is only mutable after creation.
function ApplicationBasicFields({app,creating=false}:{app?:App;creating?:boolean}){
 return <div className="application-basic-fields">
  <Field label="应用名称"><Input name="name" required maxLength={200} defaultValue={app?.name}/></Field>
  <Field label="应用 URL"><Input name="url" type="url" placeholder="https://app.example.com" defaultValue={app?.url??''}/></Field>
  <Field label="应用准入"><Select name="accessPolicy" defaultValue={app?.accessPolicy??'auto'}><SelectItem value="auto">自动授权（推荐）</SelectItem><SelectItem value="authorized">指定授权</SelectItem><SelectItem value="authenticated">认证后访问</SelectItem></Select></Field>
  {creating?<Field label="客户端类型"><ClientModeSelect name="clientMode"/></Field>:<Field label="应用状态"><Select name="status" defaultValue={app?.status??'active'}><SelectItem value="active">启用</SelectItem><SelectItem value="disabled">停用</SelectItem></Select></Field>}
  <div className="application-basic-option"><Check name="returnIdentities" label="UserInfo 返回身份及其组织节点" defaultChecked={app?.authConfig.returnIdentities??false}/></div>
 </div>
}
function ClientModeSelect({name,mode='confidential'}:{name:string;mode?:'public'|'confidential'}){
 return <Select name={name} defaultValue={mode}><SelectItem value="confidential">机密客户端（服务端）</SelectItem><SelectItem value="public">公开客户端（浏览器 / 原生应用）</SelectItem></Select>
}
function basicPayload(data:FormData){
 return {name:value(data,'name'),url:value(data,'url')||null,accessPolicy:value(data,'accessPolicy'),returnIdentities:checked(data,'returnIdentities')}
}
function CreateApplicationForm({capabilities,cancel,onCreated}:{capabilities:AuthenticationCapabilities;cancel:()=>void;onCreated:(app:App)=>void}){
 const [policy,setPolicy]=useState<ChannelPolicy>(()=>({...capabilities.policyProfiles.business.defaultPolicy,registration:[]})),actions=useActions()
 return <Form className="application-editor" onSubmit={data=>actions.run(async()=>{
  if(!policy.login.length)throw Error('至少选择一种登录方式')
  const app=await api<App>('/admin/applications','POST',{...basicPayload(data),clientMode:value(data,'clientMode'),...registrationSettings(policy)})
  onCreated(app)
 })}>
  <div className="application-create-grid">
   <Card><CardHeader><CardTitle><h2>基本设置</h2></CardTitle></CardHeader><CardContent><ApplicationBasicFields creating/></CardContent></Card>
   <Card><CardHeader><CardTitle><h2>登录方式</h2></CardTitle></CardHeader><CardContent><ChannelPolicyFields policy={policy} onChange={setPolicy} available={capabilities.channels.filter(c=>!c.providerKind).map(c=>c.id)} capabilities={capabilities} busy={actions.busy}/></CardContent></Card>
  </div>
  <div className="application-editor-actions"><Button variant="secondary" className="center-config-secondary" onClick={cancel} disabled={actions.busy}>取消</Button><Button type="submit" className="center-config-primary" disabled={actions.busy}>登记应用</Button></div>
 </Form>
}
function EditApplicationBasics({app,save,busy}:{app:App;save:(data:FormData)=>unknown;busy:boolean}){
 return <Form className="application-editor" onSubmit={save}>
  <Card><CardHeader><CardTitle><h2>基本设置</h2></CardTitle></CardHeader><CardContent><ApplicationBasicFields app={app}/></CardContent><CardFooter className="center-config-footer"><Button type="submit" className="center-config-primary" disabled={busy}>保存</Button></CardFooter></Card>
 </Form>
}
function ApplicationDetail({id,me,close,onChange,onDelete}:{id:string;me:Me;close:()=>void;onChange:()=>void;onDelete:(app:App)=>void}){
  const load=useData<AppDetail>('/admin/applications/'+id,true),[tab,setTab]=useState('basic'),actions=useActions()
  const path='/admin/applications/'+id
  if(!load.data)return <><div className="task-toolbar"><InlineAction onClick={close}><ArrowLeft size={14}/>返回应用列表</InlineAction></div><DataState load={load}>{()=>null}</DataState></>
  if(load.data.system)return <><DetailHeading title={load.data.name} description="内置应用" action={<Button variant="secondary" onClick={close}><ArrowLeft size={16}/>返回应用列表</Button>}/><Tabs value={tab} onValueChange={setTab}><TabsList><TabsTrigger value="basic">认证接入</TabsTrigger><TabsTrigger value="fields">注册字段</TabsTrigger></TabsList><TabsContent value={tab}>{tab==="fields"?<Card><CardHeader><CardTitle><h2>注册字段</h2></CardTitle></CardHeader><CardContent><FieldGrants app={load.data} reload={load.reload}/></CardContent></Card>:<CenterApplicationConfig app={load.data} reload={()=>{load.reload();onChange()}}/>}</TabsContent></Tabs></>
  return <><DetailHeading title={load.data?.name??'应用详情'} description={'应用配置 · '+id} action={<div className="toolbar">{load.data&&<InlineAction danger disabled={load.data.status!=='disabled'} onClick={()=>onDelete(load.data!)}>删除应用</InlineAction>}<InlineAction onClick={close}><ArrowLeft size={14}/>返回应用列表</InlineAction></div>}/><SettingsLayout value={tab} onValueChange={setTab} items={[['basic','基本设置'],['protocol','认证接入'],['admission','应用准入'],['members','授权人员'],['api','接口权限'],['fields','字段权限']].map(([id,label])=>({id,label}))}>
  <div className={tab==='basic'||tab==='protocol'?'application-detail-section':'settings-section'}><DataState load={{...load,loading:load.loading&&tab!=='protocol'}}>{app=>tab==='basic'?<EditApplicationBasics key={app.updatedAt} app={app} busy={actions.busy} save={data=>actions.run(async()=>{await api(path,'PATCH',{...basicPayload(data),status:value(data,'status')});load.reload();onChange()})}/>:tab==='protocol'?<Protocol app={app} reload={()=>{load.reload();onChange()}}/>:tab==='admission'?<Admission app={app} reload={load.reload}/>:tab==='members'?<Members app={app}/>:tab==='api'?<Form onSubmit={data=>actions.run(async()=>{await api(path+'/api-grants','PUT',{operations:data.getAll('operation').map(String)});load.reload()})}><p className="note">未勾选的操作默认拒绝；已授予操作当前适用于集团范围，不以应用准入组织限制 API 数据。账号注册仅允许受信服务端应用，在其独立核验人员后调用。</p><div className="check-grid">{me.operations.map(code=><Check key={code} name="operation" value={code} label={operationNames[code]??code} defaultChecked={app.grants.operations.includes(code)}/>)}</div><FormButtons busy={actions.busy}/></Form>:<FieldGrants app={app} reload={load.reload}/>}</DataState></div></SettingsLayout></>
}
const operationNames:Record<string,string>={'person.create':'创建/匹配人员','person.list':'查询人员列表','person.read':'读取人员详情','person.update':'修改人员','person.field.read':'读取字段配置','organization.list':'查询组织树','organization.read':'读取组织节点','membership.read':'查询组织归属','membership.add':'添加组织归属','membership.remove':'解除组织归属','identity.type.read':'查询身份类型','identity.read':'查询人员身份','identity.add':'添加人员身份','identity.remove':'移除人员身份','relation.type.read':'查询关系类型','relation.read':'查询人员关系','relation.create':'建立人员关系','relation.remove':'解除人员关系'}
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
    if(rotate&&!await actions.confirm('重新生成会立即使旧密钥及相关授权凭证失效，业务服务必须更新配置。请输入完整应用名称确认：',{expected:app.name}))return false
    const request=++generation.current
    setSecret(null)
    await actions.run(async()=>{
      const result=await api<{secret:string}>(path+(rotate?'/rotate':''),'POST',rotate?{confirmName:app.name}:undefined)
      if(request===generation.current&&document.visibilityState!=='hidden')setSecret(result.secret)
    },rotate?'密钥已重新生成，旧密钥已失效':'已读取密钥')
  }
  return <div className="mb-4"><h3 className="subheading">应用凭证</h3><dl className="kv mb-3"><dt>Client ID</dt><dd><Id value={app.id}/></dd><dt>Client Secret</dt><dd>{app.oidc?.hasSecret?'已自动生成':'无（公开客户端或未配置）'}</dd></dl>
    {app.oidc?.hasSecret&&<><div className="secret"><code className="block break-all select-all" aria-label="应用 Secret">{secret??'••••••••••••••••'}</code><ActionGroup className="mt-2">{secret===null?<InlineAction disabled={actions.busy} onClick={()=>void request(false)}>查看密钥</InlineAction>:<><InlineAction onClick={()=>{generation.current++;setSecret(null)}}>隐藏密钥</InlineAction><InlineAction onClick={()=>void actions.run(()=>navigator.clipboard.writeText(secret),'已复制')}>复制密钥</InlineAction></>}<InlineAction danger disabled={actions.busy} onClick={()=>void request(true)}>重新生成密钥</InlineAction></ActionGroup><p className="note mt-2">明文 30 秒自动隐藏；查看与重新生成均记录审计。</p></div></>}
  </div>
}
function RegistrationReadiness({app,descriptors}:{app:AppDetail;descriptors:ChannelDescriptor[]}){
  const fields=app.registrationFields
  const enabled=(channel:string)=>app.status==='active'&&app.registrationPolicy==='open'&&app.channels.policy.registration.includes(channel)
  const loginReady=(channel:string)=>fields.loginFields.length>0||channel==='wechat_mini'&&fields.verifiedMobileAvailable
  const channels=descriptors.filter(c=>c.registration&&(!c.providerKind||app.externalProviders.some(p=>p.kind===c.providerKind))).map(({id:channel,label})=>{
    const reason=app.status!=='active'?'应用已停用':!enabled(channel)?'渠道未允许注册':!app.channels.available.includes(channel)?'提供方未关联或停用':channel==='wecom_workbench'&&!app.workbenchDirect?'工作台免登协议未就绪':!fields.ready?'注册字段未就绪':!loginReady(channel)?'缺少可用登录标识':'注册策略与字段已就绪'
    return {channel,label,reason}
  })
  return <Card><CardHeader><CardTitle><h2>自主注册配置检查</h2></CardTitle></CardHeader><CardContent><p className="note mb-2">下列为已保存配置的检查结果，不代表第三方平台真机认证或应用准入已通过。</p><Table headers={['注册渠道','当前配置状态']}>{channels.map(c=><TableRow key={c.channel}><TableCell>{c.label}</TableCell><TableCell>{c.reason}</TableCell></TableRow>)}</Table>{channels.some(c=>enabled(c.channel))&&fields.missingWriteFields.length>0&&<p className="note danger-text mt-2">注册缺少必填字段写权限：{fields.missingWriteFields.map(f=>f.name+'（'+f.code+'）').join('、')}。</p>}{channels.some(c=>enabled(c.channel))&&(channels.some(c=>enabled(c.channel)&&!loginReady(c.channel))?<p className="note danger-text mt-2">注册需要至少一个启用、唯一且可写的登录字段（邮箱或手机号）。</p>:<p className="note mt-2">可用登录标识：{[...fields.loginFields.map(f=>f.name),...(fields.verifiedMobileAvailable&&enabled('wechat_mini')?['小程序已验证手机号']:[])].join(' / ')}。</p>)}<p className="note mt-2">注册与自动授权独立，若希望新用户注册后直接进入应用，还需配置适当的准入策略。</p></CardContent></Card>
}

function Protocol({app,reload}:{app:AppDetail;reload:()=>void}){
  const load=useData<AuthenticationCapabilities>('/admin/authentication-capabilities')
  return <DataState load={load}>{capabilities=><ProtocolConfiguration app={app} reload={reload} capabilities={capabilities}/>}</DataState>
}
function ProtocolConfiguration({app,reload,capabilities}:{app:AppDetail;reload:()=>void;capabilities:AuthenticationCapabilities}){
 const actions=useActions(),path='/admin/applications/'+app.id
 return <section className="center-config application-protocol">
  <ApplicationAuthenticationCards app={app} reload={reload}/>
  <Card><CardHeader><CardTitle><h2>OAuth / OIDC 配置</h2></CardTitle></CardHeader><CardContent>
   <div className="detail-grid" key={JSON.stringify(app.oidc)}>
    <ApplicationSecret app={app}/>
    <Form onSubmit={data=>actions.run(async()=>{const mode=value(data,'mode');if(app.oidc&&mode!==app.oidc.mode&&!await actions.confirm('切换客户端类型会撤销已有协议凭证；切换为公开客户端将清除密钥。继续？'))return false;await api(path+'/oidc','PUT',{mode,redirectUris:value(data,'redirectUris').split('\n').map(s=>s.trim()).filter(Boolean)});reload()},'协议配置已保存')}>
     <Field label="客户端类型"><ClientModeSelect name="mode" mode={app.oidc?.mode}/></Field>
     <Field label="精确回调地址" help="每行一个；修改回调会撤销原有协议授权。"><Textarea name="redirectUris" defaultValue={app.oidc?.redirectUris.join('\n')} placeholder="https://app.example.com/callback"/></Field>
     <div className="application-editor-actions"><Button type="submit" className="center-config-primary" disabled={actions.busy}>保存协议配置</Button></div>
    </Form>
   </div>
   <p className="note mt-3">企业微信工作台：{app.workbenchDirect?'主动免登协议已就绪':'主动免登尚未就绪'}</p>
  </CardContent></Card>
  <RegistrationReadiness app={app} descriptors={capabilities.channels}/>
 </section>
}
function Admission({app,reload}:{app:AppDetail;reload:()=>void}){
  const orgs=useData<Organization[]>('/admin/organizations'),actions=useActions(),path='/admin/applications/'+app.id
  const [picking,setPicking]=useState(false)
  return <div className="detail-grid"><div><SectionHeading title="组织节点允许" action={<Button variant="secondary" size="sm" disabled={actions.busy||orgs.loading||!orgs.data?.length||!!orgs.error} onClick={()=>setPicking(true)}>选择授权组织</Button>}/><p className="note mb-3">授权自动向下级继承，人员绑定多个节点时任一有效授权即可。</p><Table headers={['已授权组织','操作']}>{app.grants.organizations.map(id=><TableRow key={id}><TableCell>{orgs.data?.find(o=>o.id===id)?.name??id}</TableCell><TableCell><InlineAction danger disabled={actions.busy} onClick={async()=>{if(await actions.confirm('撤销此组织授权？'))void actions.run(async()=>{await api(path+'/organization-grants/'+id,'PUT',{allowed:false});reload()})}}>撤销</InlineAction></TableCell></TableRow>)}</Table>
  {!app.grants.organizations.length&&<ViewState message="暂无授权组织"/>}
  {orgs.error&&<DataState load={orgs}>{()=>null}</DataState>}
  {picking&&orgs.data&&<Suspense fallback={<ViewState kind="loading" compact/>}><OrganizationTreePicker organizations={orgs.data} selectedIds={app.grants.organizations} inherit title="选择授权组织" confirmLabel="确认授权" busy={actions.busy} onClose={()=>setPicking(false)} onConfirm={ids=>actions.run(async()=>{
    const before=new Set(app.grants.organizations),next=new Set(ids)
    await api(path+'/organization-grants','PUT',{add:ids.filter(id=>!before.has(id)),remove:app.grants.organizations.filter(id=>!next.has(id))})
    reload()
  },'组织授权已保存')}/></Suspense>}</div><div><h3 className="subheading">个人例外</h3><p className="note mb-3">个人禁止优先于组织、自动及认证后访问规则；恢复默认重新计算授权。</p><Table headers={['人员 ID','决策','操作']}>{app.grants.persons.map(p=><TableRow key={p.personId}><TableCell><Id value={p.personId}/></TableCell><TableCell><Status value={p.decision}/></TableCell><TableCell><InlineAction onClick={()=>void actions.run(async()=>{await api(path+'/person-grants/'+p.personId,'PUT',{decision:'default'});reload()})}>恢复默认</InlineAction></TableCell></TableRow>)}</Table><Form className="mt-3" onSubmit={data=>actions.run(async()=>{await api(path+'/person-grants/'+value(data,'person'),'PUT',{decision:value(data,'decision')});reload()})}><Field label="人员 ID"><Input name="person" required pattern="[1-9][0-9]*"/></Field><Field label="准入决策"><Select name="decision"><SelectItem value="allow">允许</SelectItem><SelectItem value="deny">禁止</SelectItem><SelectItem value="default">默认</SelectItem></Select></Field><FormButtons busy={actions.busy} label="设置个人授权"/></Form></div></div>
}
function FieldGrants({app,reload}:{app:AppDetail;reload:()=>void}){
  const fields=useData<FieldDef[]>('/admin/person-fields'),actions=useActions()
  return <DataState load={fields}>{rows=><Form key={fieldRevision(rows)+grantRevision(app.grants.fields)} onSubmit={data=>actions.run(async()=>{await api('/admin/applications/'+app.id+'/field-grants','PUT',{expectedFields:fieldRevision(rows),expectedGrants:grantRevision(app.grants.fields),fields:rows.map(f=>({fieldId:f.id,canRead:checked(data,'read_'+f.id),canWrite:checked(data,'write_'+f.id)})).filter(g=>g.canRead||g.canWrite)});reload()})}><div className="action-row"><p className="note">新增字段默认不开放。写权限不等于读权限；停用字段不会返回给应用。</p><Refresh onClick={()=>{fields.reload();reload()}}/></div><Table headers={['字段','编码','启用','允许读取','允许修改']}>{rows.map(f=><TableRow key={f.id}><TableCell>{f.name}</TableCell><TableCell className="mono">{f.code}</TableCell><TableCell><Status value={f.enabled}/></TableCell><TableCell><Check name={'read_'+f.id} label="读取" defaultChecked={app.grants.fields.find(g=>g.fieldId===f.id)?.canRead??false}/></TableCell><TableCell><Check name={'write_'+f.id} label="修改" defaultChecked={app.grants.fields.find(g=>g.fieldId===f.id)?.canWrite??false}/></TableCell></TableRow>)}</Table><FormButtons busy={actions.busy}/></Form>}</DataState>
}

function Members({app}:{app:AppDetail}){
 const [page,setPage]=useState(1),[filter,setFilter]=useState('all'),path='/admin/applications/'+app.id,load=useData<{items:ApplicationMembership[];total:number}>(path+'/members?page='+page+'&pageSize=20&filter='+filter),actions=useActions()
 async function change(personId:string,decision:'deny'|'default'|'allow'){
   if(decision==='deny'&&!await actions.confirm('禁止该人员访问本应用？再次登录不会自动恢复。'))return false
   await actions.run(async()=>{await api(path+'/person-grants/'+personId,'PUT',{decision});load.reload()})
 }
 return <><p className="note mb-3">展示实际准入、自动授权记录及本应用注册人员；个人禁止优先。恢复默认按当前策略重新计算。</p><div className="action-row"><Select className="filter-select" aria-label="授权人员筛选" value={filter} onValueChange={v=>{setFilter(v);setPage(1)}}><SelectItem value="all">全部相关人员</SelectItem><SelectItem value="registered">本应用注册</SelectItem><SelectItem value="allowed">允许访问</SelectItem><SelectItem value="denied">禁止 / 暂不可访问</SelectItem></Select><ActionGroup><Refresh onClick={load.reload}/></ActionGroup></div><DataState load={load}>{data=><Table headers={['姓名 / 人员 ID','注册来源','授权来源','授权时间','实际状态','操作']}>{data.items.map(r=><TableRow key={r.personId}><TableCell>{r.name||'未填写姓名'}<div><Id value={r.personId}/></div></TableCell><TableCell>{sourceName(r.registeredSource)}<div className="note">{methodLabel(r.registrationMethod)} · {fmt(r.registeredAt)}</div></TableCell><TableCell>{grantLabel(r.source,r.autoSource)}{r.autoSource&&r.source!=='automatic'&&<div className="note">{grantLabel('automatic',r.autoSource)}</div>}</TableCell><TableCell>{fmt(r.grantAt)}</TableCell><TableCell><Status value={r.decision==='allowed'?'allow':r.decision==='disabled'?'disabled':'deny'}/></TableCell><TableCell><div className="toolbar">{r.manualDecision==='deny'?<InlineAction disabled={actions.busy} onClick={()=>void change(r.personId,'default')}>恢复访问规则</InlineAction>:<InlineAction danger disabled={actions.busy} onClick={()=>void change(r.personId,'deny')}>禁止访问</InlineAction>}{r.decision!=='allowed'&&r.manualDecision!=='deny'&&<InlineAction disabled={actions.busy} onClick={()=>void change(r.personId,'allow')}>人工允许</InlineAction>}</div></TableCell></TableRow>)}</Table>}</DataState><Pagination page={page} setPage={setPage} total={load.data?.total} loading={load.loading} unit="位人员"/></>
}

function ApplicationIdentity({name,id,onOpen}:{name:string;id:string;onOpen:()=>void}){
 return <button type="button" className="flex min-w-50 cursor-pointer items-center gap-3 rounded-lg text-left hover:text-foreground" onClick={onOpen} aria-label={'查看 '+name}><span className="grid size-10 shrink-0 place-items-center rounded-lg border border-border bg-accent text-[13px] font-semibold" aria-hidden="true">{Array.from(name.trim()).slice(0,2).join('').toUpperCase()}</span><span><span className="app-name">{name}</span><span className="row-secondary"><Id value={id}/></span></span></button>
}
