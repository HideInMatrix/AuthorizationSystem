import {useMemo,useRef,useState} from 'react'
import {ArrowLeft,Folder,Users} from 'lucide-react'
import './organization.css'
import {FileTree} from '../components/ui/file-tree'
import {createFileTreeModel,descendantIds} from '../components/ui/file-tree-model'
import {Sheet,SheetDetails} from '../components/ui/sheet'
import {TableRow,TableCell} from '../components/ui/table'
import {Button} from '../components/ui/button'
import {api,useData} from '../lib/api'
import type {Organization,Me,Person} from '../lib/types'
import {PageTitle,InlineAction,ActionGroup,DataState,Input,Select,SelectItem,Field,Form,FormButtons,CreateButton,Refresh,useActions,value,can,fmt,Status,Table,Pagination} from '../components/layout'

const EMPTY:Organization[]=[]

export function OrganizationPage({me}:{me:Me}){
 const load=useData<Organization[]>('/admin/organizations',true),[selected,setSelected]=useState<string|null>(null),[editor,setEditor]=useState<'create'|'edit'|null>(null),actions=useActions()
 const [collapsed,setCollapsed]=useState(new Set<string>()),[mobileDetail,setMobileDetail]=useState(false),[memberVersion,setMemberVersion]=useState(0)
 const rows=load.data??EMPTY,model=useMemo(()=>createFileTreeModel(rows),[rows])
 const active=model.byId.get(selected??'')??rows[0],scrollRef=useRef<HTMLDivElement>(null),detailRef=useRef<HTMLDivElement>(null)
 const editable=can(me,'organization.write'),readMembers=can(me,'person.read')
 const excluded=useMemo(()=>active&&editor==='edit'?descendantIds(model,active.id):new Set<string>(),[model,active,editor])
 const close=()=>setEditor(null)
 function inspect(node:Organization){setSelected(node.id);setMobileDetail(true);detailRef.current?.scrollTo(0,0)}
 function revealParent(id:string){setCollapsed(old=>{const next=new Set(old),seen=new Set<string>();let current:string|null=id;while(current&&!seen.has(current)){seen.add(current);next.delete(current);current=model.byId.get(current)?.parentId??null}return next})}
 function refresh(){load.reload();setMemberVersion(v=>v+1)}
 return <div className="organization-page">
  <PageTitle title="组织管理" description="浏览组织层级，查看节点资料和直属成员。" action={<Refresh onClick={refresh}/>}/>
  <div className="organization-split" data-mobile-detail={mobileDetail}>
   <section className="organization-tree-pane" aria-label="组织导航">
    <div className="organization-pane-header">
     <div className="file-tree-toolbar"><h2>组织树</h2><span className="note">{rows.length} 个节点</span></div>
     <div className="toolbar"><InlineAction onClick={()=>setCollapsed(new Set())}>全部展开</InlineAction><InlineAction onClick={()=>setCollapsed(new Set(Array.from(model.children.keys()).filter((id):id is string=>id!==null)))}>全部折叠</InlineAction>{load.loading&&load.data&&<span role="status" className="note">刷新中…</span>}</div>
    </div>
    <div className="organization-tree-scroll" ref={scrollRef}>
     <DataState load={{...load,loading:load.loading&&!load.data}} empty="尚无组织节点，请完成首次初始化。">{nodes=><FileTree nodes={nodes} selectedId={active?.id??null} collapsedIds={collapsed} onCollapsedChange={setCollapsed} onSelect={inspect} scrollRef={scrollRef} label="组织树"/>}</DataState>
    </div>
   </section>
   <section className="organization-detail-pane" aria-label="组织节点详情">
    {active?<><header className="organization-pane-header organization-node-header">
     <div className="min-w-0"><Button className="organization-back" variant="ghost" size="sm" onClick={()=>{setMobileDetail(false);requestAnimationFrame(()=>scrollRef.current?.querySelector<HTMLElement>('[role=tree]')?.focus({preventScroll:true}))}}><ArrowLeft size={15}/>返回组织树</Button><div className="organization-node-name"><Folder size={21} aria-hidden="true"/><h2>{active.name}</h2></div><p className="note mt-1">创建于 {fmt(active.createdAt)}</p></div>
     {editable&&<ActionGroup><Button variant="outline" size="default" onClick={()=>setEditor('edit')}>编辑节点</Button><CreateButton label="新建下级节点" onClick={()=>{revealParent(active.id);setEditor('create')}}/></ActionGroup>}
    </header><div className="organization-detail-scroll" ref={detailRef}>
     <div className="organization-members"><div className="organization-members-heading"><Users size={17} aria-hidden="true"/><h3>直属成员</h3></div><p className="note mb-3">仅展示直接归属于当前节点的人员，不包含下级组织成员。</p>
      {readMembers?<OrganizationMembers key={active.id+':'+memberVersion} organizationId={active.id}/>:<div className="empty">当前账号没有人员读取权限。</div>}
     </div>
    </div></>:<div className="empty">选择组织节点后查看详情和成员。</div>}
   </section>
  </div>
  <Sheet open={!!editor&&!!active}>{editor&&active?<SheetDetails title={editor==='create'?'新建组织节点':'编辑 · '+active.name} description={editor==='create'?'上级：'+active.name:'维护组织名称及上级归属'} close={close}>
   {editor==='create'?<Form key={'create:'+active.id} onSubmit={data=>actions.run(async()=>{const node=await api<Organization>('/admin/organizations','POST',{parentId:active.id,name:value(data,'name')});setSelected(node.id);setEditor(null);load.reload()})}>
    <Field label="节点名称"><Input name="name" required maxLength={200} autoFocus/></Field><FormButtons busy={actions.busy} cancel={close} label="创建节点"/>
   </Form>:<><Form key={active.id+active.updatedAt} onSubmit={data=>actions.run(async()=>{const parentId=value(data,'parentId');await api('/admin/organizations/'+active.id,'PATCH',{name:value(data,'name'),...(me.kind==='super'&&active.parentId?{parentId}:{})});if(parentId&&parentId!==active.parentId)revealParent(parentId);setEditor(null);load.reload()})}>
    <Field label="节点名称"><Input name="name" defaultValue={active.name} required maxLength={200}/></Field>{me.kind==='super'&&active.parentId&&<Field label="直接上级"><Select name="parentId" defaultValue={active.parentId} required>{rows.filter(r=>!excluded.has(r.id)).map(r=><SelectItem key={r.id} value={r.id}>{r.name}</SelectItem>)}</Select></Field>}<FormButtons busy={actions.busy} cancel={close}/>
   </Form>{me.kind==='super'&&active.parentId&&<div className="inspector-section"><h3 className="subheading">危险操作</h3><p className="note mb-3">存在下级、人员或授权引用时不可删除。</p><InlineAction danger disabled={actions.busy} onClick={async()=>{if(await actions.confirm('删除该节点？存在下级、人员或授权引用时将拒绝删除。'))void actions.run(async()=>{await api('/admin/organizations/'+active.id,'DELETE');setSelected(active.parentId);setEditor(null);load.reload()})}}>删除节点</InlineAction></div>}</>}
  </SheetDetails>:undefined}</Sheet>
 </div>
}

function OrganizationMembers({organizationId}:{organizationId:string}){
 const [page,setPage]=useState(1)
 const load=useData<{items:Person[];total:number}>('/admin/persons?organizationId='+encodeURIComponent(organizationId)+'&page='+page+'&pageSize=20')
 return <><div className="task-table"><DataState load={load}>{data=>data.items.length?<Table headers={['姓名','手机号','邮箱','状态']} className="organization-member-table">{data.items.map(p=><TableRow key={p.personId}><TableCell className="font-medium">{p.name||'未填写姓名'}</TableCell><TableCell>{p.mobile||'—'}</TableCell><TableCell>{p.email||'—'}</TableCell><TableCell><Status value={p.status}/></TableCell></TableRow>)}</Table>:<div className="empty">当前节点暂无直属成员</div>}</DataState></div><Pagination page={page} setPage={setPage} total={load.data?.total} loading={load.loading} unit="位成员"/></>
}
