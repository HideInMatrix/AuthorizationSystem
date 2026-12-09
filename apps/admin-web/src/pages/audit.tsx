import {ViewState} from '../components/view-state'
import {TaskLayout,Inspector,FilterDisclosure} from '../components/task-layout'
import {DatePicker} from '../components/ui/date-picker'
import {TableRow,TableCell} from '../components/ui/table'
import {useState} from 'react'
import {Button} from '../components/ui/button'
import {useData} from '../lib/api'
import type {Audit} from '../lib/types'
import {ActionGroup,InlineAction,DataState,Table,Status,Id,Input,Select,SelectItem,Field,Form,Refresh,fmt,Pagination} from '../components/layout'
export function AuditPage(){
  const [page,setPage]=useState(1),[filters,setFilters]=useState({action:'',resource:'',result:'',from:'',to:''}),[draft,setDraft]=useState(filters),[advanced,setAdvanced]=useState(false),[selected,setSelected]=useState<Audit|null>(null)
  const params=new URLSearchParams(Object.entries(filters).filter(([,v])=>v))
  const load=useData<{items:Audit[];total:number}>('/admin/audit-logs?page='+page+'&pageSize=20&'+params)
  function apply(next:typeof filters){setFilters(next);setPage(1);setSelected(null)}
  const invalid=!!draft.from&&!!draft.to&&draft.from>=draft.to
  const clear=()=>{const empty={action:'',resource:'',result:'',from:'',to:''};setDraft(empty);apply(empty)}
  return <>
    <TaskLayout list={<><div className="task-toolbar"><Form className="person-lookup" onSubmit={()=>apply({...filters,action:draft.action.trim()})}><Input leadingIcon="search" aria-label="搜索审计操作" placeholder="搜索操作编码" value={draft.action} onChange={e=>setDraft({...draft,action:e.target.value})} maxLength={100}/><Button type="submit" variant="outline">搜索</Button></Form><Select aria-label="审计结果筛选" value={filters.result} onValueChange={v=>{setDraft({...draft,result:v});apply({...filters,result:v})}}><SelectItem value="">全部结果</SelectItem><SelectItem value="success">成功</SelectItem><SelectItem value="failure">失败</SelectItem><SelectItem value="denied">拒绝</SelectItem></Select><ActionGroup className="task-toolbar-actions"><Refresh onClick={load.reload}/></ActionGroup></div>
    <FilterDisclosure open={advanced} onOpenChange={setAdvanced} count={[filters.resource,filters.from,filters.to].filter(Boolean).length} clear={clear}><div className="form-grid"><Field label="资源类型"><Input value={draft.resource} placeholder="例如 person、application" onChange={e=>setDraft({...draft,resource:e.target.value})} maxLength={100}/></Field><Field label="起始日期（UTC）"><DatePicker utc value={draft.from} onValueChange={v=>setDraft({...draft,from:v})}/></Field><Field label="截止日期（不含，UTC）"><DatePicker utc value={draft.to} onValueChange={v=>setDraft({...draft,to:v})}/></Field></div>{invalid&&<p role="alert" className="danger-text note mt-2">截止日期必须晚于起始日期。</p>}<div className="toolbar mt-3"><Button disabled={invalid} onClick={()=>apply({...draft,action:draft.action.trim(),resource:draft.resource.trim()})}>应用筛选</Button><InlineAction onClick={clear}>重置</InlineAction></div></FilterDisclosure>
    <div className="task-table mt-3"><DataState load={load}>{data=>data.items.length?<Table className="audit-table" headers={['操作时间','操作','资源','结果','操作详情']}>{data.items.map(r=><TableRow key={r.id} data-state={selected?.id===r.id?'selected':undefined}><TableCell>{fmt(r.occurredAt)}</TableCell><TableCell className="mono">{r.action}</TableCell><TableCell>{r.resourceType}</TableCell><TableCell><Status value={r.result}/></TableCell><TableCell><InlineAction onClick={()=>setSelected(r)}>查看</InlineAction></TableCell></TableRow>)}</Table>:<ViewState message="暂无匹配审计记录"/>}</DataState></div><Pagination page={page} setPage={p=>{setPage(p);setSelected(null)}} total={load.data?.total} loading={load.loading}/></>}
    detail={selected?<Inspector title="审计事件" description={selected.action} close={()=>setSelected(null)}><div className="toolbar mb-4"><Status value={selected.result}/><span className="note">{fmt(selected.occurredAt)}</span></div><dl className="kv"><dt>事件 ID</dt><dd><Id value={selected.id}/></dd><dt>资源类型</dt><dd>{selected.resourceType}</dd><dt>资源 ID</dt><dd><Id value={selected.resourceId}/></dd><dt>操作人员</dt><dd><Id value={selected.actorAccountId}/></dd><dt>来源应用</dt><dd><Id value={selected.appId}/></dd></dl><section className="inspector-section"><h3 className="subheading">事件详情</h3><pre className="audit-detail">{JSON.stringify(selected.detail,null,2)}</pre></section></Inspector>:undefined}/>
  </>
}
