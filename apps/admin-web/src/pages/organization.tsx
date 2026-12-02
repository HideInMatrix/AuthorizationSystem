import {useState} from 'react'
import { Building2, FolderTree, ChevronRight } from 'lucide-react'
import {Button} from '../components/ui/button'
import {api,useData} from '../lib/api'
import type {Organization,Me} from '../lib/types'
import {PageTitle,Panel,DataState,Id,Input,Select,Field,Form,FormButtons,CreateButton,Refresh,useActions,value,can,fmt} from '../components/layout'

function flatten(rows:Organization[]){
  const children=new Map<string|null,Organization[]>()
  for(const row of rows){const list=children.get(row.parentId)??[];list.push(row);children.set(row.parentId,list)}
  const result:{row:Organization;depth:number}[]=[],seen=new Set<string>()
  const stack=(children.get(null)??[]).slice().reverse().map(row=>({row,depth:0}))
  while(stack.length){const item=stack.pop()!;if(seen.has(item.row.id))continue;seen.add(item.row.id);result.push(item);for(const row of (children.get(item.row.id)??[]).slice().reverse())stack.push({row,depth:item.depth+1})}
  for(const row of rows)if(!seen.has(row.id))result.push({row,depth:0})
  return result
}
function descendants(rows:Organization[],id:string){
  const set=new Set([id])
  let changed=true
  while(changed){changed=false;for(const row of rows)if(row.parentId&&set.has(row.parentId)&&!set.has(row.id)){set.add(row.id);changed=true}}
  return set
}
export function OrganizationPage({me}:{me:Me}){
  const load=useData<Organization[]>('/admin/organizations'),[selected,setSelected]=useState<string|null>(null),[creating,setCreating]=useState(false),actions=useActions()
  const rows=load.data??[],active=rows.find(r=>r.id===selected)??rows[0],tree=flatten(rows)
  const editable=can(me,'organization.write')
  return <><PageTitle title="组织管理" description="维护单集团组织树与任意层级节点。组织归属独立于身份和应用授权。" action={<div className="toolbar"><Refresh onClick={load.reload}/>{editable&&active&&<CreateButton label="新建下级节点" onClick={()=>setCreating(true)}/>}</div>}/>
    <div className="two-col"><Panel title="组织树" description={rows.length+' 个可见节点'}><DataState load={load} empty="尚无组织节点，请完成首次初始化。">{()=> <div className="tree">{tree.map(({row,depth})=><button key={row.id} className={active?.id===row.id?'selected':''} style={{paddingLeft:10+Math.min(depth,14)*14}} onClick={()=>{setSelected(row.id);setCreating(false)}}><ChevronRight size={13} className={rows.some(r=>r.parentId===row.id)?'':'opacity-0'}/>{row.parentId?<Building2 size={16}/>:<FolderTree size={17}/>}<span className="tree-name">{row.name}</span></button>)}</div>}</DataState></Panel>
    {active?<div>{creating?<Panel title="新建组织节点" description={'上级：'+active.name}><Form key={active.id} onSubmit={async data=>{if(await actions.run(async()=>{const node=await api<Organization>('/admin/organizations','POST',{parentId:active.id,name:value(data,'name')});setSelected(node.id);load.reload();setCreating(false)})){} }}><Field label="节点名称"><Input name="name" required maxLength={200} autoFocus/></Field><FormButtons busy={actions.busy} cancel={()=>setCreating(false)} label="创建节点"/></Form></Panel>:<Panel title={active.name} description="组织节点详情"><dl className="kv"><dt>节点 ID</dt><dd><Id value={active.id}/></dd><dt>直接上级</dt><dd>{rows.find(r=>r.id===active.parentId)?.name??'根节点 / 范围起点'}</dd><dt>创建时间</dt><dd>{fmt(active.createdAt)}</dd></dl>{editable&&<><div className="divider my-4"/><Form key={active.id+active.updatedAt} onSubmit={data=>actions.run(async()=>{const parentId=value(data,'parentId');await api('/admin/organizations/'+active.id,'PATCH',{name:value(data,'name'),...(me.kind==='super'&&active.parentId?{parentId}: {})});load.reload()})}><Field label="节点名称"><Input name="name" defaultValue={active.name} required maxLength={200}/></Field>{me.kind==='super'&&active.parentId&&<Field label="直接上级"><Select name="parentId" defaultValue={active.parentId} required>{rows.filter(r=>!descendants(rows,active.id).has(r.id)).map(r=><option key={r.id} value={r.id}>{r.name}</option>)}</Select></Field>}<FormButtons busy={actions.busy}/></Form>{me.kind==='super'&&active.parentId&&<div className="toolbar mt-5"><Button className="danger" disabled={actions.busy} onClick={()=>{if(window.confirm('删除该节点？存在下级、人员或授权引用时将拒绝删除。'))void actions.run(async()=>{await api('/admin/organizations/'+active.id,'DELETE');setSelected(active.parentId);load.reload()})}}>删除节点</Button></div>}</>}</Panel>}
    <Panel title="直接下级"><TableChildren rows={rows.filter(r=>r.parentId===active.id)} select={id=>{setSelected(id);setCreating(false)}}/></Panel></div>:<Panel title="节点详情"><p className="note">选择组织节点后查看和维护。</p></Panel>}
    </div></>
}
function TableChildren({rows,select}:{rows:Organization[];select:(id:string)=>void}){return rows.length?<div className="tree">{rows.map(r=><button key={r.id} onClick={()=>select(r.id)}><Building2 size={16}/>{r.name}<Id value={r.id}/></button>)}</div>:<div className="empty">暂无直接下级</div>}
