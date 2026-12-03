import {useState} from 'react'
import {SourceDetails,SourceFilters,useRegistrationFilters,sourceName,methodLabel,grantLabel} from '../components/registration'
import {Button} from '../components/ui/button'
import {api,useData} from '../lib/api'
import type {PersonApplication,Person,Field as FieldDef,Me,Organization,IdentityType,RelationType,Identity,Relation,Account} from '../lib/types'
import {PageTitle,Panel,DataState,Table,Status,Id,Input,Select,Field,Form,FormButtons,CreateButton,Refresh,useActions,value,can,Pagination,fmt} from '../components/layout'

function fieldValue(field:FieldDef,person:Person|undefined){
  if(!person)return null
  return ['name','mobile','idCard','email'].includes(field.code)?person[field.code as 'name'|'mobile'|'idCard'|'email']:person.extraFields[field.code]
}
function DynamicInput({field,person}:{field:FieldDef;person?:Person}){
  const v=fieldValue(field,person),name=field.code,label=field.name+(field.required?' *':'')
  if(field.type==='boolean')return <Field label={label}><Select name={name} defaultValue={v===null||v===undefined?'':String(v)} required={field.required}><option value="">未设置</option><option value="true">是</option><option value="false">否</option></Select></Field>
  if(field.type==='single_select')return <Field label={label}><Select name={name} defaultValue={String(v??'')} required={field.required}><option value="">请选择</option>{field.options?.map(o=><option key={o.code} value={o.code}>{o.name}</option>)}</Select></Field>
  if(field.type==='multi_select')return <Field label={label} help="可按 Ctrl / Command 多选"><Select name={name} multiple defaultValue={Array.isArray(v)?v.map(String):[]} required={field.required}>{field.options?.map(o=><option key={o.code} value={o.code}>{o.name}</option>)}</Select></Field>
  return <Field label={label} help={field.type==='number'?'使用精确十进制文本':field.type==='datetime'?'例如 2026-12-01T09:00:00+08:00':undefined}><Input name={name} defaultValue={String(v??'')} type={field.code==='email'?'email':field.type==='date'?'date':'text'} required={field.required} maxLength={1000}/></Field>
}
function personBody(data:FormData,fields:FieldDef[]){
  const body:Record<string,unknown>={},extraFields:Record<string,unknown>={}
  for(const f of fields.filter(f=>f.enabled)){
    const str=value(data,f.code)
    const v=f.type==='multi_select'?data.getAll(f.code).map(String):str===''?null:f.type==='boolean'?str==='true':str
    if(['name','mobile','idCard','email'].includes(f.code))body[f.code]=v;else extraFields[f.code]=v
  }
  if(Object.keys(extraFields).length)body.extraFields=extraFields
  return body
}
export function PersonPage({me}:{me:Me}){
  const [page,setPage]=useState(1),[selected,setSelected]=useState<string|null>(null),[creating,setCreating]=useState(false)
  const filters=useRegistrationFilters()
  const list=useData<{items:Person[]}>('/admin/persons?page='+page+'&pageSize=20&'+filters.query),fields=useData<FieldDef[]>('/admin/person-fields'),actions=useActions()
  return <><PageTitle title="人员档案" description="统一人员资料、动态字段、组织归属、身份与人员关系。" action={<div className="toolbar"><Refresh onClick={()=>{list.reload();fields.reload()}}/>{me.kind==='super'&&<CreateButton label="创建人员" onClick={()=>{setSelected(null);setCreating(true)}}/>}</div>}/>
    <Panel title="人员列表">{me.kind==='super'&&<SourceFilters filters={filters} resetPage={()=>setPage(1)} person/>}<DataState load={list}>{data=>data.items.length?<Table headers={['姓名','手机号','邮箱','人员 ID','首次注册应用','注册渠道','状态','操作']}>{data.items.map(p=><tr key={p.personId} className={selected===p.personId?'selected':''}><td className="font-medium">{p.name||'未填写姓名'}</td><td>{p.mobile||'—'}</td><td>{p.email||'—'}</td><td><Id value={p.personId}/></td><td>{sourceName(p.registeredSource)}</td><td>{methodLabel(p.registrationMethod)}</td><td><Status value={p.status}/></td><td><button className="text-btn" onClick={()=>{setCreating(false);setSelected(p.personId)}}>详情</button></td></tr>)}</Table>:<div className="empty">暂无人员记录</div>}</DataState><Pagination page={page} setPage={setPage} hasMore={(list.data?.items.length??0)===20}/></Panel>
    {creating&&<Panel title="创建或匹配人员" description="重复匹配不会覆盖原档案。"><DataState load={fields}>{rules=><Form onSubmit={data=>actions.run(async()=>{const r=await api<{personId:string;result:string}>('/admin/persons','POST',personBody(data,rules));setCreating(false);setSelected(r.personId);list.reload()},'人员已创建或匹配')}><div className="form-grid">{rules.filter(f=>f.enabled).sort((a,b)=>a.sort-b.sort).map(f=><DynamicInput key={f.id} field={f}/>)}</div><FormButtons busy={actions.busy} cancel={()=>setCreating(false)} label="创建 / 匹配"/></Form>}</DataState></Panel>}
    {selected&&<PersonDetails key={selected} id={selected} me={me} fields={fields.data??[]} close={()=>setSelected(null)} onChange={list.reload}/>}
    </>
}
function PersonDetails({id,me,fields,close,onChange}:{id:string;me:Me;fields:FieldDef[];close:()=>void;onChange:()=>void}){
  const detail=useData<Person>('/admin/persons/'+id),[tab,setTab]=useState('profile'),actions=useActions()
  const editable=can(me,'person.write')
  const tabs=[['profile','基本资料'],['affiliation','归属与身份'],['relations','人员关系'],...(me.kind==='super'?[['applications','应用授权']]:[]),...(can(me,'account.read')?[['account','账号']]:[])]
  return <Panel title={detail.data?.name||'人员详情'} description={id} action={<Button className="secondary" onClick={close}>关闭</Button>}><div className="segment">{tabs.map(([key,label])=><button key={key} className={tab===key?'selected':''} onClick={()=>setTab(key)}>{label}</button>)}</div>
  <DataState load={detail}>{p=>tab==='profile'?<><div className="toolbar mb-4"><Status value={p.status}/><span className="note">创建于 {fmt(p.createdAt)}</span></div><SourceDetails data={p}/>
  {editable?<Form key={p.updatedAt+fields.map(f=>f.id).join(',')} onSubmit={data=>actions.run(async()=>{await api('/admin/persons/'+id,'PATCH',personBody(data,fields));detail.reload();onChange()})}><div className="form-grid">{fields.filter(f=>f.enabled).sort((a,b)=>a.sort-b.sort).map(f=><DynamicInput key={f.id} field={f} person={p}/>)}</div><FormButtons busy={actions.busy}/></Form>:<dl className="kv">{fields.filter(f=>f.enabled).map(f=><div key={f.id} className="contents"><dt>{f.name}</dt><dd>{String(fieldValue(f,p)??'—')}</dd></div>)}</dl>}
  {fields.some(f=>!f.enabled&&fieldValue(f,p)!==undefined&&fieldValue(f,p)!==null)&&<div className="note mt-3">停用字段的历史资料仍保留，不参与编辑。</div>}
  {me.kind==='super'&&<div className="toolbar mt-4"><Button className={p.status==='active'?'danger':'secondary'} disabled={actions.busy} onClick={()=>{if(window.confirm('确认变更人员状态？'))void actions.run(async()=>{await api('/admin/persons/'+id+'/status','PUT',{status:p.status==='active'?'disabled':'active'});detail.reload();onChange()})}}>{p.status==='active'?'停用人员':'启用人员'}</Button></div>}</>:tab==='affiliation'?<Affiliations id={id} me={me}/>:tab==='relations'?<Relations id={id} me={me}/>:tab==='applications'?<PersonApplications id={id}/>:<PersonAccount id={id} me={me} email={p.email}/>}</DataState></Panel>
}
function Affiliations({id,me}:{id:string;me:Me}){
  const organizations=useData<Organization[]>('/admin/organizations'),members=useData<string[]>('/admin/persons/'+id+'/organizations'),identities=useData<Identity[]>('/admin/persons/'+id+'/identities'),types=useData<IdentityType[]>('/admin/identity-types'),actions=useActions()
  const name=(key:string)=>organizations.data?.find(r=>r.id===key)?.name??key
  return <div className="detail-grid"><div><h3 className="subheading">直接组织归属</h3><DataState load={members}>{rows=><Table headers={['组织节点','操作']}>{rows.map(org=><tr key={org}><td>{name(org)}</td><td>{can(me,'membership.write')&&<button className="text-btn danger-text" onClick={()=>{if(window.confirm('解除组织归属？'))void actions.run(async()=>{await api('/admin/persons/'+id+'/organizations/'+org,'DELETE');members.reload()})}}>解除</button>}</td></tr>)}</Table>}</DataState>
  {can(me,'membership.write')&&<Form className="mt-3" onSubmit={data=>actions.run(async()=>{await api('/admin/persons/'+id+'/organizations/'+value(data,'org'),'PUT');members.reload()})}><Field label="添加归属"><Select name="org" required><option value="">选择组织</option>{organizations.data?.map(o=><option key={o.id} value={o.id}>{o.name}</option>)}</Select></Field><FormButtons busy={actions.busy} label="绑定"/></Form>}</div>
  <div><h3 className="subheading">节点身份</h3><DataState load={identities}>{rows=><Table headers={['身份','组织','状态','操作']}>{rows.map(r=><tr key={r.identityTypeId+':'+r.organizationId}><td>{r.name}</td><td>{r.organizationName}</td><td><Status value={r.enabled}/></td><td>{can(me,'identity.write')&&<button className="text-btn danger-text" onClick={()=>{if(window.confirm('删除该身份关联？'))void actions.run(async()=>{await api('/admin/persons/'+id+'/identities/'+r.identityTypeId+'/'+r.organizationId,'DELETE');identities.reload()})}}>移除</button>}</td></tr>)}</Table>}</DataState>
  {can(me,'identity.write')&&<Form className="mt-3" onSubmit={data=>actions.run(async()=>{await api('/admin/persons/'+id+'/identities/'+value(data,'type')+'/'+value(data,'org'),'PUT');identities.reload()})}><Field label="身份类型"><Select name="type" required><option value="">选择类型</option>{types.data?.filter(t=>t.enabled).map(t=><option key={t.id} value={t.id}>{t.name}</option>)}</Select></Field><Field label="所在组织"><Select name="org" required><option value="">选择组织</option>{organizations.data?.map(o=><option key={o.id} value={o.id}>{o.name}</option>)}</Select></Field><FormButtons busy={actions.busy} label="添加身份"/></Form>}</div></div>
}
function Relations({id,me}:{id:string;me:Me}){
  const [page,setPage]=useState(1),relations=useData<Relation[]>('/admin/persons/'+id+'/relations?page='+page+'&pageSize=20'),types=useData<RelationType[]>('/admin/relation-types'),actions=useActions()
  return <><DataState load={relations}>{rows=><Table headers={['关系名称','方向','关联人员 ID','状态','操作']}>{rows.map(r=><tr key={r.relationId}><td>{r.relationName}</td><td>{r.direction==='out'?'正向':'反向'}</td><td><Id value={r.relatedPersonId}/></td><td><Status value={r.enabled}/></td><td>{can(me,'relation.write')&&<button className="text-btn danger-text" onClick={()=>{if(window.confirm('删除该人员关系？'))void actions.run(async()=>{await api('/admin/persons/'+id+'/relations/'+r.relationId,'DELETE');relations.reload()})}}>移除</button>}</td></tr>)}</Table>}</DataState><Pagination page={page} setPage={setPage} hasMore={(relations.data?.length??0)===20}/>
  {can(me,'relation.write')&&<Form className="mt-4" onSubmit={data=>actions.run(async()=>{await api('/admin/persons/'+id+'/relations','POST',{relationTypeId:value(data,'type'),relatedPersonId:value(data,'person'),direction:value(data,'direction')});relations.reload()})}><div className="form-grid"><Field label="关系类型"><Select name="type" required><option value="">请选择</option>{types.data?.filter(t=>t.enabled).map(t=><option key={t.id} value={t.id}>{t.forwardName} / {t.reverseName}</option>)}</Select></Field><Field label="方向"><Select name="direction"><option value="out">正向</option><option value="in">反向</option></Select></Field><Field label="关联人员 ID"><Input name="person" inputMode="numeric" required pattern="[1-9][0-9]*"/></Field></div><FormButtons busy={actions.busy} label="建立关系"/></Form>}</>
}
function PersonAccount({id,me,email}:{id:string;me:Me;email:string|null}){
  const account=useData<Account|null>('/admin/persons/'+id+'/account'),actions=useActions()
  if(account.loading)return <div className="empty">加载中</div>
  if(account.error)return <div className="empty">{account.error}</div>
  if(account.data)return <><SourceDetails data={account.data}/><dl className="kv"><dt>人员 ID</dt><dd><Id value={account.data.personId}/></dd><dt>用户名</dt><dd>{account.data.username??'未设置'}</dd><dt>状态</dt><dd><Status value={account.data.status}/></dd><dt>密码登录</dt><dd>{account.data.hasPassword?'已设置':'未设置'}</dd></dl></>
  return <><p className="note mb-4">该人员尚无统一账号。</p>{me.kind==='super'&&<Form onSubmit={data=>actions.run(async()=>{await api('/admin/persons/'+id+'/account','POST',{username:value(data,'username'),password:value(data,'password')});account.reload()})}><div className="form-grid"><Field label="邮箱 / 登录账号"><Input name="username" required type="email" maxLength={254} defaultValue={email??''} autoComplete="off"/></Field><Field label="初始密码" help="至少 12 个字符"><Input name="password" type="password" required minLength={12} autoComplete="new-password"/></Field></div><FormButtons busy={actions.busy} label="创建统一账号"/></Form>}</>
}

function PersonApplications({id}:{id:string}){
 const load=useData<PersonApplication[]>('/admin/persons/'+id+'/applications'),actions=useActions()
 return <><div className="toolbar mb-3"><Refresh onClick={load.reload}/><p className="note">该人员已关联的应用、注册来源及实时准入状态。</p></div><DataState load={load}>{rows=><Table headers={['应用','注册来源','授权方式','授权时间','状态','操作']}>{rows.map(r=><tr key={r.appId}><td>{r.appName}<div><Id value={r.appId}/></div></td><td>{r.registered?'首次注册应用':'—'}</td><td>{grantLabel(r.source,r.autoSource)}{r.autoSource&&r.source!=='automatic'&&<div className="note">{grantLabel('automatic',r.autoSource)}</div>}</td><td>{fmt(r.grantAt)}</td><td><Status value={r.decision==='allowed'?'allow':r.decision==='disabled'?'disabled':'deny'}/></td><td><button className="text-btn" disabled={actions.busy} onClick={()=>{if(r.manualDecision!=='deny'&&!window.confirm('禁止访问此应用？'))return;void actions.run(async()=>{await api('/admin/applications/'+r.appId+'/person-grants/'+id,'PUT',{decision:r.manualDecision==='deny'?'default':'deny'});load.reload()})}}>{r.manualDecision==='deny'?'恢复访问规则':'禁止访问'}</button></td></tr>)}</Table>}</DataState></>
}
