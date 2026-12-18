import {ViewState} from '../components/view-state'
import {fieldRevision} from '../lib/field-revision'
import {TableRow,TableCell} from '../components/ui/table'
import './persons.css'
import {lazy,useId,useState} from 'react'
import {FolderTree} from 'lucide-react'
import {Label} from '../components/ui/label'
import {TaskLayout,Inspector,FilterDisclosure} from '../components/task-layout'
import {Button} from '../components/ui/button'
import {DatePicker} from '../components/ui/date-picker'
import {SourceDetails,SourceFilters,useRegistrationFilters,sourceName,methodLabel,grantLabel} from '../components/registration'
import {LazyView} from '../components/lazy-view'
const PersonLoginManagement=lazy(()=>import('../components/person-login-management').then(m=>({default:m.PersonLoginManagement})))
const OrganizationTreePicker=lazy(()=>import('../components/organization-tree-picker').then(m=>({default:m.OrganizationTreePicker})))
import {Tabs,TabsList,TabsTrigger,TabsContent} from '../components/ui/tabs'
import {api,useData} from '../lib/api'
import type {PersonApplication,Person,Field as FieldDef,Me,Organization,IdentityType,RelationType,Identity,Relation,Account} from '../lib/types'
import {InlineAction,ActionGroup,DataState,Table,Status,Id,Input,Select,SelectItem,Field,Form,FormButtons,CreateButton,Refresh,useActions,value,can,Pagination,fmt} from '../components/layout'

function fieldValue(field:FieldDef,person:Person|undefined){
  if(!person)return null
  return field.builtIn?person[field.code as 'name'|'mobile'|'idCard'|'email']:person.extraFields[field.code]
}
function DynamicInput({field,person}:{field:FieldDef;person?:Person}){
  const v=fieldValue(field,person),name=field.code,label=field.name+(field.required?' *':'')
  if(field.type==='boolean')return <Field label={label}><Select name={name} defaultValue={v===null||v===undefined?'':String(v)} required={field.required}><SelectItem value="">未设置</SelectItem><SelectItem value="true">是</SelectItem><SelectItem value="false">否</SelectItem></Select></Field>
  if(field.type==='single_select')return <Field label={label}><Select name={name} defaultValue={String(v??'')} required={field.required}><SelectItem value="">请选择</SelectItem>{field.options?.map(o=><SelectItem key={o.code} value={o.code}>{o.name}</SelectItem>)}</Select></Field>
  if(field.type==='multi_select')return <Field label={label} help="打开下拉列表，可连续选择多个选项"><Select name={name} multiple defaultValue={Array.isArray(v)?v.map(String):[]} required={field.required}>{field.options?.map(o=><SelectItem key={o.code} value={o.code}>{o.name}</SelectItem>)}</Select></Field>
  if(field.type==='date')return <Field label={label}><DatePicker name={name} defaultValue={String(v??'')} required={field.required}/></Field>
  return <Field label={label} help={field.type==='number'?'使用精确十进制文本':field.type==='datetime'?'例如 2026-12-01T09:00:00+08:00':undefined}><Input name={name} defaultValue={String(v??'')} type={field.code==='email'?'email':field.code==='mobile'?'tel':'text'} required={field.required} maxLength={1000}/></Field>
}
function personBody(data:FormData,fields:FieldDef[],original?:Person){
  const body:Record<string,unknown>={},extraFields:Record<string,unknown>={}
  for(const f of fields.filter(f=>f.enabled)){
    const str=value(data,f.code)
    const v=f.type==='multi_select'?data.getAll(f.code).map(String):str===''?null:f.type==='boolean'?str==='true':str
    if(original&&JSON.stringify(v??null)===JSON.stringify(fieldValue(f,original)??null))continue
    if(original&&Array.isArray(v)&&!v.length&&fieldValue(f,original)==null)continue
    if(f.builtIn)body[f.code]=v;else extraFields[f.code]=v
  }
  if(Object.keys(extraFields).length)body.extraFields=extraFields
  return body
}
export function PersonPage({me}:{me:Me}){
  const [page,setPage]=useState(1),[selected,setSelected]=useState<string|null>(null),[creating,setCreating]=useState(false)
  const [advanced,setAdvanced]=useState(false),[keyword,setKeyword]=useState(''),[personId,setPersonId]=useState(''),[idDraft,setIdDraft]=useState('')
  const filters=useRegistrationFilters()
  const list=useData<{items:Person[];total:number}>('/admin/persons?page='+page+'&pageSize=20&'+filters.query+(personId?'&personId='+encodeURIComponent(personId):'')),fields=useData<FieldDef[]>('/admin/person-fields'),actions=useActions()
  const close=()=>{setSelected(null);setCreating(false)}
  const select=(id:string)=>{setCreating(false);setSelected(id)}
  const filtered=(data:Person[])=>data.filter(p=>!keyword.trim()||[p.name,p.mobile,p.email,p.personId].some(v=>v?.toLocaleLowerCase().includes(keyword.trim().toLocaleLowerCase())))
  return <>
  <TaskLayout list={<>
    <div className="task-toolbar"><Input leadingIcon="search" aria-label="搜索当前页人员" placeholder="搜索当前页姓名、手机号或邮箱" value={keyword} onChange={e=>setKeyword(e.target.value)} />
    {me.kind==='super'&&<Select aria-label="人员状态筛选" value={filters.status} onValueChange={v=>{filters.setStatus(v);setPage(1)}}><SelectItem value="">全部状态</SelectItem><SelectItem value="active">启用</SelectItem><SelectItem value="disabled">停用</SelectItem></Select>}
    <ActionGroup className="task-toolbar-actions"><Refresh onClick={()=>{list.reload();fields.reload()}}/>{me.kind==='super'&&<CreateButton label="创建人员" onClick={()=>{setSelected(null);setCreating(true)}}/>}</ActionGroup>
    </div>
    <div className="task-toolbar"><Form className="person-lookup" onSubmit={()=>{setPersonId(idDraft.trim());setPage(1);setKeyword('');close()}}><Input aria-label="全库人员 ID" placeholder="输入完整人员 ID" value={idDraft} pattern="[1-9][0-9]{0,18}" inputMode="numeric" onChange={e=>setIdDraft(e.target.value)}/><Button variant="outline" type="submit">定位</Button>{personId&&<InlineAction onClick={()=>{setIdDraft('');setPersonId('');setPage(1)}}>清除定位</InlineAction>}</Form>
    {me.kind==='super'&&<FilterDisclosure open={advanced} onOpenChange={setAdvanced} count={filters.count} clear={()=>{filters.clear();setPage(1)}}><SourceFilters filters={filters} resetPage={()=>setPage(1)} person showStatus={false}/></FilterDisclosure>}</div>
    <div className="task-table"><DataState load={list}>{data=>filtered(data.items).length?<Table className="person-table" headers={['姓名 / 人员 ID','联系方式','首次注册应用','注册渠道','状态','操作']}>{filtered(data.items).map(p=><TableRow key={p.personId} data-state={selected===p.personId?'selected':undefined}><TableCell><Button variant="inline" size="compact" className="font-medium" onClick={()=>select(p.personId)}>{p.name||'未填写姓名'}</Button><span className="row-secondary"><Id value={p.personId}/></span></TableCell><TableCell>{p.mobile||'—'}<span className="row-secondary">{p.email||'—'}</span></TableCell><TableCell>{sourceName(p.registeredSource)}</TableCell><TableCell>{methodLabel(p.registrationMethod)}</TableCell><TableCell><Status value={p.status}/></TableCell><TableCell><InlineAction onClick={()=>select(p.personId)}>详情</InlineAction></TableCell></TableRow>)}</Table>:<ViewState message={keyword?'当前页无匹配人员':'暂无人员'}/>}</DataState></div>
    {keyword&&<p className="note mt-2">当前页匹配 {filtered(list.data?.items??[]).length} 人；分页总数按服务端筛选统计。</p>}
    <Pagination page={page} setPage={setPage} total={list.data?.total} loading={list.loading} unit="位人员"/>
  </>} detail={creating?<CreatePerson close={close} onCreated={id=>{setCreating(false);setSelected(id);list.reload()}}/>:selected?<PersonDetails key={selected} id={selected} me={me} close={close} onChange={list.reload}/>:undefined}/>
  </>
}
type RegistrationPlan={ready:boolean;missingWriteFields:{code:string;name:string}[];loginFields:{code:string;name:string}[];fields:FieldDef[];revision:string}
function CreatePerson({close,onCreated}:{close:()=>void;onCreated:(id:string)=>void}){
  const plan=useData<RegistrationPlan>('/admin/persons/registration-fields'),actions=useActions()
  return <Inspector title="创建人员" close={close}><DataState load={plan}>{p=>!p.ready||!p.loginFields.length?<div className="space-y-3"><p>内置应用的注册字段配置未就绪。</p>{p.missingWriteFields.length>0&&<p className="note">必填字段缺少写权限：{p.missingWriteFields.map(f=>f.name).join('、')}</p>}{!p.loginFields.length&&<p className="note">请为内置应用配置至少一个可写的唯一登录字段（邮箱或手机号）。</p>}<Refresh onClick={plan.reload}/></div>:<Form key={p.revision} onSubmit={data=>actions.run(async()=>{
    const password=value(data,'$password')
    if(password!==value(data,'$confirmation'))throw new Error('两次输入的密码不一致。')
    const r=await api<{personId:string}>('/admin/persons','POST',{...personBody(data,p.fields),password,expectedFields:p.revision})
    onCreated(r.personId)
  },'人员已创建')}><div className="form-grid">{p.fields.map(f=><DynamicInput key={f.id} field={f}/>)}</div><p className="note mt-3">登录账号：{p.loginFields.map(f=>f.name).join(' / ')}，至少填写一项；同时填写时优先使用邮箱。</p><div className="form-grid mt-4"><Field label="个人密码 *"><Input name="$password" type="password" minLength={12} maxLength={512} required autoComplete="new-password"/></Field><Field label="确认密码 *"><Input name="$confirmation" type="password" minLength={12} maxLength={512} required autoComplete="new-password"/></Field></div><FormButtons busy={actions.busy} cancel={close} label="创建人员"/></Form>}</DataState></Inspector>
}
function PersonDetails({id,me,close,onChange}:{id:string;me:Me;close:()=>void;onChange:()=>void}){
  const detail=useData<Person&{fieldDefinitions:FieldDef[]}>('/admin/persons/'+id),[tab,setTab]=useState('profile'),actions=useActions()
  const fields=detail.data?.fieldDefinitions??[]
  const editable=can(me,'person.write')
  async function remove(){
    const confirmed=await actions.confirm('永久删除该停用人员及其登录凭证、组织关系、应用授权和会话。历史审计保留；此操作不可撤销。请输入人员 ID：'+id,{expected:id})
    if(!confirmed)return
    void actions.run(async()=>{await api('/admin/persons/'+id,'DELETE',{confirmId:id});close();onChange()},'人员及账号已删除')
  }
  const tabs=[['profile','基本资料'],['identity','身份'],['relations','人员关系'],...(me.kind==='super'?[['applications','应用授权']]:[]),...(can(me,'account.read')?[['account','登录管理']]:[])]
  return <Inspector title={detail.data?.name||'人员详情'} description={id} close={close}><Tabs value={tab} onValueChange={setTab}><TabsList>{tabs.map(([key,label])=><TabsTrigger key={key} value={key}>{label}</TabsTrigger>)}</TabsList><TabsContent value={tab}>
  <DataState load={detail}>{p=>tab==='profile'?<><div className="action-row mb-4"><div className="toolbar"><Status value={p.status}/><Refresh onClick={()=>{detail.reload()}}/><span className="note">创建于 {fmt(p.createdAt)}</span></div>{me.kind==='super'&&<ActionGroup ><InlineAction danger={p.status==='active'} disabled={actions.busy} onClick={async()=>{if(await actions.confirm('确认变更人员状态？'))void actions.run(async()=>{await api('/admin/persons/'+id+'/status','PUT',{status:p.status==='active'?'disabled':'active'});detail.reload();onChange()})}}>{p.status==='active'?'停用人员':'启用人员'}</InlineAction>{id!==me.personId&&p.status==='disabled'&&<InlineAction danger disabled={actions.busy} onClick={remove}>删除人员</InlineAction>}</ActionGroup>}</div>
  {editable?<Form key={p.revision+fieldRevision(fields)} onSubmit={data=>actions.run(async()=>{await api('/admin/persons/'+id,'PATCH',{...personBody(data,fields,p),expectedRevision:p.revision,expectedFields:fieldRevision(fields)});detail.reload();onChange()})}><div className="form-grid">{fields.filter(f=>f.enabled).sort((a,b)=>a.sort-b.sort).map(f=><DynamicInput key={f.id} field={f} person={p}/>)}</div><FormButtons busy={actions.busy}/></Form>:<dl className="kv">{fields.filter(f=>f.enabled).map(f=><div key={f.id} className="contents"><dt>{f.name}</dt><dd>{String(fieldValue(f,p)??'—')}</dd></div>)}</dl>}
  <details className="secondary-details mt-4"><summary>注册与创建来源</summary><SourceDetails data={p}/></details>{fields.some(f=>!f.enabled&&fieldValue(f,p)!==undefined&&fieldValue(f,p)!==null)&&<div className="note mt-3">停用字段的历史资料仍保留，不参与编辑。</div>}
</>:tab==='identity'?<Identities id={id} me={me} onChange={onChange}/>:tab==='relations'?<Relations id={id} me={me}/>:tab==='applications'?<PersonApplications id={id}/>:<PersonAccount id={id} me={me} email={p.email} onDelete={id!==me.personId?remove:undefined} onChange={()=>{detail.reload();onChange()}}/>}</DataState></TabsContent></Tabs></Inspector>
}
function Identities({id,me,onChange}:{id:string;me:Me;onChange:()=>void}){
  const editable=can(me,'identity.write')
  const organizations=useData<Organization[]>(editable?'/admin/organizations':null),identities=useData<Identity[]>('/admin/persons/'+id+'/identities'),types=useData<IdentityType[]>(editable?'/admin/identity-types':null),actions=useActions()
  const [picking,setPicking]=useState(false),[organization,setOrganization]=useState<Organization|null>(null)
  const triggerId=useId()
  return <><h3 className="subheading">节点身份</h3><DataState load={identities}>{rows=><Table headers={['身份','组织','状态','操作']}>{rows.map(r=><TableRow key={r.identityTypeId+':'+r.organizationId}><TableCell>{r.name}</TableCell><TableCell>{r.organizationName}</TableCell><TableCell><Status value={r.enabled}/></TableCell><TableCell>{can(me,'identity.write')&&<InlineAction danger onClick={async()=>{if(await actions.confirm(r.enabled&&!rows.some(i=>i.enabled&&i.organizationId===r.organizationId&&i.identityTypeId!==r.identityTypeId)?'移除最后一个有效身份，将退出该组织。确认移除？':'移除该身份？'))void actions.run(async()=>{await api('/admin/persons/'+id+'/identities/'+r.identityTypeId+'/'+r.organizationId,'DELETE');identities.reload();onChange()})}}>移除</InlineAction>}</TableCell></TableRow>)}</Table>}</DataState>
  {editable&&<Form className="mt-3" onSubmit={data=>actions.run(async()=>{
    const type=value(data,'type')
    if(!type||!organization)throw new Error('请选择身份类型和所在组织。')
    await api('/admin/persons/'+id+'/identities/'+type+'/'+organization.id,'PUT')
    identities.reload();onChange()
  })}>
    <div className="form-grid">
      <Field label="身份类型"><Select name="type" required><SelectItem value="">选择类型</SelectItem>{types.data?.filter(t=>t.enabled).map(t=><SelectItem key={t.id} value={t.id}>{t.name}</SelectItem>)}</Select></Field>
      <div className="field">
        <Label htmlFor={triggerId} className="leading-5">所在组织</Label>
        <Button id={triggerId} variant="outline" className="min-w-0 justify-between font-normal" aria-haspopup="dialog" aria-expanded={picking}
          disabled={actions.busy||!organizations.data?.length} onClick={()=>setPicking(true)}>
          <span className="truncate" title={organization?.name}>{organization?.name??(organizations.loading?'加载中…':organizations.error?'加载失败':organizations.data?.length?'选择组织':'暂无可选组织')}</span>
          <FolderTree aria-hidden="true" className="text-muted-foreground"/>
        </Button>
        {organizations.error&&<InlineAction onClick={organizations.reload}>重新加载组织</InlineAction>}
      </div>
    </div>
    <FormButtons busy={actions.busy} disabled={!organization} label="添加身份"/>
  </Form>}
  {editable&&picking&&organizations.data&&<LazyView label="组织树">
    <OrganizationTreePicker single title="选择所在组织" organizations={organizations.data} selectedId={organization?.id??null} onConfirm={setOrganization} onClose={()=>setPicking(false)}/>
  </LazyView>}</>
}
function Relations({id,me}:{id:string;me:Me}){
  const [page,setPage]=useState(1),relations=useData<{items:Relation[];total:number}>('/admin/persons/'+id+'/relations?page='+page+'&pageSize=20'),types=useData<RelationType[]>('/admin/relation-types'),actions=useActions()
  return <><DataState load={relations}>{data=>data.items.length?<Table headers={['关系名称','方向','关联人员 ID','状态','操作']}>{data.items.map(r=><TableRow key={r.relationId}><TableCell>{r.relationName}</TableCell><TableCell>{r.direction==='out'?'正向':'反向'}</TableCell><TableCell><Id value={r.relatedPersonId}/></TableCell><TableCell><Status value={r.enabled}/></TableCell><TableCell>{can(me,'relation.write')&&<InlineAction danger onClick={async()=>{if(await actions.confirm('删除该人员关系？'))void actions.run(async()=>{await api('/admin/persons/'+id+'/relations/'+r.relationId,'DELETE');relations.reload()})}}>移除</InlineAction>}</TableCell></TableRow>)}</Table>:<ViewState message="暂无人员关系"/>}</DataState><Pagination page={page} setPage={setPage} total={relations.data?.total} loading={relations.loading}/>
  {can(me,'relation.write')&&<Form className="mt-4" onSubmit={data=>actions.run(async()=>{await api('/admin/persons/'+id+'/relations','POST',{relationTypeId:value(data,'type'),relatedPersonId:value(data,'person'),direction:value(data,'direction')});relations.reload()})}><div className="form-grid"><Field label="关系类型"><Select name="type" required><SelectItem value="">请选择</SelectItem>{types.data?.filter(t=>t.enabled).map(t=><SelectItem key={t.id} value={t.id}>{t.forwardName} / {t.reverseName}</SelectItem>)}</Select></Field><Field label="方向"><Select name="direction"><SelectItem value="out">正向</SelectItem><SelectItem value="in">反向</SelectItem></Select></Field><Field label="关联人员 ID"><Input name="person" inputMode="numeric" required pattern="[1-9][0-9]*"/></Field></div><FormButtons busy={actions.busy} label="建立关系"/></Form>}</>
}
function PersonAccount({id,me,email,onChange,onDelete}:{id:string;me:Me;email:string|null;onChange:()=>void;onDelete?:()=>void}){
  const account=useData<Account>('/admin/persons/'+id+'/account')
  return <DataState load={account}>{row=><><dl className="person-login-summary" aria-label="登录概况"><div><dt>登录账号</dt><dd>{row.username}</dd></div><div><dt>人员状态</dt><dd><Status value={row.status}/></dd></div><div><dt>密码登录</dt><dd>已设置</dd></div></dl>{me.kind==='super'?<LazyView label="登录管理"><PersonLoginManagement row={row} email={email} onDelete={onDelete} reload={()=>{account.reload();onChange()}}/></LazyView>:<p className="note">登录凭证由超级管理员管理。</p>}</>}</DataState>
}

function PersonApplications({id}:{id:string}){
 const load=useData<PersonApplication[]>('/admin/persons/'+id+'/applications'),actions=useActions()
 return <><div className="action-row"><p className="note">该人员已关联的应用、注册来源及实时准入状态。</p><ActionGroup><Refresh onClick={load.reload}/></ActionGroup></div><DataState load={load}>{rows=><Table headers={['应用','注册来源','授权方式','授权时间','状态','操作']}>{rows.map(r=><TableRow key={r.appId}><TableCell>{r.appName}<div><Id value={r.appId}/></div></TableCell><TableCell>{r.registered?'首次注册应用':'—'}</TableCell><TableCell>{grantLabel(r.source,r.autoSource)}{r.autoSource&&r.source!=='automatic'&&<div className="note">{grantLabel('automatic',r.autoSource)}</div>}</TableCell><TableCell>{fmt(r.grantAt)}</TableCell><TableCell><Status value={r.decision==='allowed'?'allow':r.decision==='disabled'?'disabled':'deny'}/></TableCell><TableCell><InlineAction disabled={actions.busy} onClick={async()=>{if(r.manualDecision!=='deny'&&!await actions.confirm('禁止访问此应用？'))return false;void actions.run(async()=>{await api('/admin/applications/'+r.appId+'/person-grants/'+id,'PUT',{decision:r.manualDecision==='deny'?'default':'deny'});load.reload()})}}>{r.manualDecision==='deny'?'恢复访问规则':'禁止访问'}</InlineAction></TableCell></TableRow>)}</Table>}</DataState></>
}
