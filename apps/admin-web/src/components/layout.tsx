import {createContext,useContext,useState,type ReactNode,type FormEvent,type ComponentProps} from 'react'
import { CheckCircle2, AlertCircle, LoaderCircle, X, Plus, RefreshCw } from 'lucide-react'
import {Button} from './ui/button'
import {Input as ShadcnInput} from './ui/input'
import {Textarea as ShadcnTextarea} from './ui/textarea'
import {Label} from './ui/label'
import {Card,CardHeader,CardContent} from './ui/card'
import {Table as ShadcnTable,TableHeader,TableBody,TableRow,TableHead} from './ui/table'
import type {Load} from '../lib/api'
import type {Me} from '../lib/types'

type Notice={text:string;error:boolean}
const NoticeContext=createContext<(notice:Notice)=>void>(()=>{})
export function Notifications({children}:{children:ReactNode}){
  const [notice,setNotice]=useState<Notice|null>(null)
  return <NoticeContext.Provider value={setNotice}>{children}{notice&&<div role={notice.error?'alert':'status'} className={'toast '+(notice.error?'toast-error':'')}><span>{notice.error?<AlertCircle size={19}/>:<CheckCircle2 size={19}/>}</span><span>{notice.text}</span><button aria-label="关闭提示" onClick={()=>setNotice(null)}><X size={16}/></button></div>}</NoticeContext.Provider>
}
export function useActions(){
  const notify=useContext(NoticeContext)
  const [busy,setBusy]=useState(false)
  return {busy,async run(task:()=>Promise<unknown>,success='操作成功'){
    if(busy)return false
    setBusy(true)
    try{await task();notify({text:success,error:false});return true}
    catch(e){notify({text:e instanceof Error?e.message:'操作失败',error:true});return false}
    finally{setBusy(false)}
  }}
}
export function PageTitle({title,description,action}:{title:string;description:string;action?:ReactNode}){
  return <div className="page-title"><div><h1>{title}</h1><p>{description}</p></div>{action}</div>
}
export function Panel({title,description,action,children,className=''}:{title?:string;description?:string;action?:ReactNode;children:ReactNode;className?:string}){
  return <Card className={'panel gap-0 py-0 shadow-none '+className}>{title&&<CardHeader className="panel-heading flex flex-row items-center gap-3"><div><h2>{title}</h2>{description&&<p>{description}</p>}</div>{action}</CardHeader>}<CardContent className="panel-body">{children}</CardContent></Card>
}
export function DataState<T>({load,children,empty='暂无记录'}:{load:Load<T>;children:(data:T)=>ReactNode;empty?:string}){
  if(load.loading)return <div className="empty"><LoaderCircle className="animate-spin" size={20}/>加载中</div>
  if(load.error)return <div className="empty"><AlertCircle size={20}/><span>{load.error}</span><Button onClick={load.reload} className="secondary">重试</Button></div>
  if(load.data===null||(Array.isArray(load.data)&&load.data.length===0))return <div className="empty">{empty}</div>
  return children(load.data)
}
export function Table({headers,children}:{headers:string[];children:ReactNode}){return <div className="table-scroll"><ShadcnTable><TableHeader><TableRow>{headers.map((h,i)=><TableHead key={i}>{h}</TableHead>)}</TableRow></TableHeader><TableBody>{children}</TableBody></ShadcnTable></div>}
export function Status({value}:{value:string|boolean}){const ok=value===true||value==='active'||value==='success'||value==='allow';return <span className={'status '+(ok?'status-good':value==='failure'||value==='denied'||value==='deny'?'status-bad':'status-muted')}><span className="status-dot"/>{value===true||value==='active'?'启用':value===false||value==='disabled'?'停用':value==='success'?'成功':value==='failure'?'失败':value==='denied'?'拒绝':value==='allow'?'允许':value==='deny'?'禁止':value}</span>}
export function Id({value}:{value?:string|null}){return <span className="mono id-text" title={value??undefined}>{value??'—'}</span>}
export function Field({label,help,children}:{label:string;help?:string;children:ReactNode}){return <Label className="field"><span>{label}</span>{children}{help&&<small>{help}</small>}</Label>}
export function Input(props:ComponentProps<'input'>){return <ShadcnInput {...props} className={'control '+(props.className??'')}/>}
export function Select(props:ComponentProps<'select'>){return <select {...props} className={'control '+(props.className??'')}/>}
export function Textarea(props:ComponentProps<'textarea'>){return <ShadcnTextarea {...props} className={'control textarea '+(props.className??'')}/>}
export function Check({label,...props}:ComponentProps<'input'>&{label:string}){return <label className="check"><input {...props} type="checkbox"/><span>{label}</span></label>}
export function Form({onSubmit,children,className=''}:{onSubmit:(data:FormData)=>Promise<unknown>|unknown;children:ReactNode;className?:string}){
  function submit(e:FormEvent<HTMLFormElement>){e.preventDefault();void onSubmit(new FormData(e.currentTarget))}
  return <form className={'form '+className} onSubmit={submit}>{children}</form>
}
export function FormButtons({busy,label='保存',cancel}:{busy:boolean;label?:string;cancel?:()=>void}){return <div className="form-buttons">{cancel&&<Button type="button" className="secondary" onClick={cancel}>取消</Button>}<Button type="submit" disabled={busy}>{busy&&<LoaderCircle className="animate-spin" size={15}/>} {label}</Button></div>}
export function CreateButton({onClick,label='新建'}:{onClick:()=>void;label?:string}){return <Button onClick={onClick}><Plus size={16}/>{label}</Button>}
export function Refresh({onClick}:{onClick:()=>void}){return <Button className="secondary" onClick={onClick}><RefreshCw size={15}/>刷新</Button>}
export const value=(data:FormData,key:string)=>String(data.get(key)??'')
export const checked=(data:FormData,key:string)=>data.get(key)==='on'
export const fmt=(s:string|null|undefined)=>s?new Date(s).toLocaleString('zh-CN',{hour12:false}):'—'
export const can=(me:Me,cap:string)=>me.kind==='super'||me.capabilities.includes(cap)
export function Pagination({page,setPage,hasMore}:{page:number;setPage:(page:number)=>void;hasMore:boolean}){return <div className="pagination"><Button className="secondary" disabled={page===1} onClick={()=>setPage(page-1)}>上一页</Button><span>第 {page} 页</span><Button className="secondary" disabled={!hasMore} onClick={()=>setPage(page+1)}>下一页</Button></div>}
