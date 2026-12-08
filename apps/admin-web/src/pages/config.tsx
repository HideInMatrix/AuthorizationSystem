import './config.css'
import {TaskLayout,Inspector,SettingsLayout} from '../components/task-layout'
import {TableRow,TableCell} from '../components/ui/table'
import {useState} from 'react'
import {api,useData} from '../lib/api'
import type {Field as FieldDef,IdentityType,RelationType} from '../lib/types'
import {Panel,InlineAction,DataState,Table,Status,Id,Input,Select,SelectItem,Textarea,Field,Check,Form,FormButtons,CreateButton,Refresh,useActions,value,checked} from '../components/layout'
const typeNames:Record<string,string>={text:'文本',number:'数字',date:'日期',datetime:'日期时间',single_select:'单选',multi_select:'多选',boolean:'布尔值'}
export function ConfigPage(){
  const [tab,setTab]=useState('fields')
  return <><SettingsLayout value={tab} onValueChange={setTab} items={[{id:'fields',label:'人员字段',description:'资料结构与校验'},{id:'identity',label:'身份类型',description:'组织内身份'},{id:'relation',label:'关系类型',description:'人员关联'}]}>{tab==='fields'?<FieldsPage/>:<TypesPage key={tab} relation={tab==='relation'}/>}</SettingsLayout></>
}
function FieldsPage(){
  const load=useData<FieldDef[]>('/admin/person-fields'),[editing,setEditing]=useState<FieldDef|'new'|null>(null),actions=useActions()
  async function remove(field:FieldDef){
    if(field.builtIn||!await actions.confirm('永久删除字段「'+field.name+'」及所有人员的该字段值、唯一索引和应用字段授权？此操作不可恢复。请输入字段编码确认：',{expected:field.code}))return
    await actions.run(async()=>{const result=await api<{affectedPersons:number}>('/admin/person-fields/'+field.id,'DELETE',{confirmCode:field.code,expectedUpdatedAt:field.updatedAt});setEditing(null);load.reload();return result},'字段已永久删除')
  }
  return <TaskLayout list={<Panel title="人员字段" action={<div className="toolbar"><Refresh onClick={load.reload}/><CreateButton compact label="新增字段" onClick={()=>setEditing('new')}/></div>}><DataState load={load}>{rows=><Table className="person-field-table" headers={['字段名称','编码','类型','必填','唯一','状态','排序','操作']}>{rows.slice().sort((a,b)=>a.sort-b.sort).map(r=><TableRow key={r.id}><TableCell className="font-medium">{r.name}</TableCell><TableCell className="mono">{r.code}</TableCell><TableCell>{typeNames[r.type]??r.type}</TableCell><TableCell>{r.required?'是':'否'}</TableCell><TableCell>{r.uniqueEnabled?'是':'否'}</TableCell><TableCell><Status value={r.enabled}/></TableCell><TableCell>{r.sort}</TableCell><TableCell><div className="person-field-actions"><InlineAction disabled={actions.busy} onClick={()=>setEditing(r)}>编辑</InlineAction>{!r.builtIn&&<InlineAction danger disabled={actions.busy} onClick={()=>void remove(r)}>删除</InlineAction>}</div></TableCell></TableRow>)}</Table>}</DataState></Panel>} detail={editing?<FieldEditor key={editing==='new'?'new':editing.id} existing={editing==='new'?undefined:editing} close={()=>setEditing(null)} reload={load.reload}/>:undefined}/>
}
function FieldEditor({existing,close,reload}:{existing?:FieldDef;close:()=>void;reload:()=>void}){
  const [type,setType]=useState(existing?.type??'text'),actions=useActions(),base=existing?.builtIn??false
  const isOptions=type==='single_select'||type==='multi_select'
  return <Inspector title={existing?'编辑字段：'+existing.name:'新增动态字段'} description="启用新的必填或唯一规则前，系统会检查已有档案。" close={close}><Form onSubmit={data=>actions.run(async()=>{
    const options=isOptions?value(data,'options').split('\n').map(s=>s.trim()).filter(Boolean).map(line=>{const pos=line.indexOf('|');if(pos<1)throw new Error('选项须为 编码|显示名称 格式');return {code:line.slice(0,pos).trim(),name:line.slice(pos+1).trim()}}):null
    const body={name:value(data,'name'),required:checked(data,'required'),uniqueEnabled:existing?.code==='email'||(!['boolean','multi_select'].includes(type)&&checked(data,'unique')),enabled:base||checked(data,'enabled'),sort:Number(value(data,'sort')),options}
    if(existing)await api('/admin/person-fields/'+existing.id,'PATCH',{...body,expectedUpdatedAt:existing.updatedAt})
    else await api('/admin/person-fields','POST',{...body,code:value(data,'code'),type})
    reload();close()
  })}><div className="form-grid"><Field label="字段名称"><Input name="name" required defaultValue={existing?.name}/></Field><Field label="字段编码" help="创建后不可更改"><Input name="code" required pattern="[a-zA-Z][a-zA-Z0-9_]{0,63}" defaultValue={existing?.code} disabled={!!existing}/></Field><Field label="数据类型"><Select value={type} onValueChange={v=>setType(v)} disabled={!!existing}>{Object.entries(typeNames).map(([v,n])=><SelectItem key={v} value={v}>{n}</SelectItem>)}</Select></Field><Field label="显示排序"><Input name="sort" type="number" required defaultValue={existing?.sort??0}/></Field></div>
  {isOptions&&<Field label="可选项" help="每行一个选项，格式：编码|显示名称"><Textarea name="options" required defaultValue={existing?.options?.map(o=>o.code+'|'+o.name).join('\n')} placeholder={'a|选项一\nb|选项二'}/></Field>}
  <div className="check-grid"><Check name="enabled" defaultChecked={existing?.enabled??true} label="启用字段" disabled={base}/><Check name="required" defaultChecked={existing?.required??false} label="必填"/><Check name="unique" defaultChecked={existing?.code==='email'||(existing?.uniqueEnabled??false)} disabled={existing?.code==='email'||['boolean','multi_select'].includes(type)} label="参与唯一性检测"/></div><FormButtons busy={actions.busy} cancel={close}/></Form></Inspector>
}
function TypesPage({relation}:{relation:boolean}){
  const path=relation?'/admin/relation-types':'/admin/identity-types',load=useData<(IdentityType|RelationType)[]>(path),[editing,setEditing]=useState<IdentityType|RelationType|'new'|null>(null),actions=useActions()
  const existing=editing&&editing!=='new'?editing:undefined
  return <TaskLayout list={<Panel title={relation?'关系类型':'身份类型'} action={<div className="toolbar"><Refresh onClick={load.reload}/><CreateButton compact onClick={()=>setEditing('new')}/></div>}><DataState load={load}>{rows=><Table headers={['编码',...(relation?['正向名称','反向名称']:['名称']),'状态','ID','操作']}>{rows.map(r=><TableRow key={r.id}><TableCell className="mono">{r.code}</TableCell>{'forwardName'in r?<><TableCell>{r.forwardName}</TableCell><TableCell>{r.reverseName}</TableCell></>:<TableCell>{r.name}</TableCell>}<TableCell><Status value={r.enabled}/></TableCell><TableCell><Id value={r.id}/></TableCell><TableCell><InlineAction onClick={()=>setEditing(r)}>编辑</InlineAction></TableCell></TableRow>)}</Table>}</DataState></Panel>} detail={editing?<Inspector close={()=>setEditing(null)} title={(existing?'编辑':'新增')+(relation?'关系类型':'身份类型')} description="停用类型保留历史关联，不允许建立新关联。"><Form key={existing?.id??'new'} onSubmit={data=>actions.run(async()=>{const body={enabled:checked(data,'enabled'),...(relation?{forwardName:value(data,'forwardName'),reverseName:value(data,'reverseName')}:{name:value(data,'name')})};if(existing)await api(path+'/'+existing.id,'PATCH',body);else await api(path,'POST',{code:value(data,'code'),...body});load.reload();setEditing(null)})}><div className="form-grid"><Field label="类型编码"><Input name="code" required disabled={!!existing} pattern="[a-zA-Z][a-zA-Z0-9_]{0,63}" defaultValue={existing?.code}/></Field>{relation?<><Field label="正向名称"><Input name="forwardName" required defaultValue={existing&&'forwardName'in existing?existing.forwardName:''}/></Field><Field label="反向名称"><Input name="reverseName" required defaultValue={existing&&'reverseName'in existing?existing.reverseName:''}/></Field></>:<Field label="类型名称"><Input name="name" required defaultValue={existing&&'name'in existing?existing.name:''}/></Field>}</div><Check name="enabled" label="启用" defaultChecked={existing?.enabled??true}/><FormButtons busy={actions.busy} cancel={()=>setEditing(null)}/></Form></Inspector>:undefined}/>
}
