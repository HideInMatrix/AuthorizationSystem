import {createContext,useContext,useState,useRef,useEffect,useId,type ReactNode,type FormEvent,type ComponentProps} from 'react'
import { LoaderCircle, Plus, RefreshCw, ChevronLeft, ChevronRight } from 'lucide-react'
import {Button} from './ui/button'
import {ViewState} from './view-state'
export {ViewState} from './view-state'
export {Input} from './ui/input'
export {Textarea} from './ui/textarea'
export {Select,SelectItem} from './ui/select'
export {Check} from './ui/checkbox'
import {Label} from './ui/label'
import {FieldLabelContext} from './field-context'
import {Card,CardHeader,CardContent} from './ui/card'
import {Table as ShadcnTable,TableHeader,TableBody,TableRow,TableHead} from './ui/table'
import type {Load} from '../lib/api'
import type {Me} from '../lib/types'

export {Notifications,useLatestNotice,useActions} from './notifications'
export function InlineAction({danger=false,className='',type='button',...props}:ComponentProps<'button'>&{danger?:boolean}){
  return <Button {...props} type={type} variant={danger?'inline-danger':'inline'} size="compact" className={className}/>
}
export function ActionGroup({children,className=''}:{children:ReactNode;className?:string}){
  return <div className={'action-group '+className}>{children}</div>
}
export function SectionHeading({title,action}:{title:string;action?:ReactNode}){
  return <div className="section-heading"><h3 className="subheading">{title}</h3>{action&&<ActionGroup>{action}</ActionGroup>}</div>
}
export function DetailHeading({title,description,action}:{title:string;description:string;action?:ReactNode}){
  return <div className="detail-heading"><div><h1>{title}</h1><p>{description}</p></div>{action&&<ActionGroup>{action}</ActionGroup>}</div>
}
export function Panel({title,description,action,children,className=''}:{title?:string;description?:string;action?:ReactNode;children:ReactNode;className?:string}){
  return <Card className={'mb-6 '+className}>{title&&<CardHeader><div className="heading-copy"><h2 className="text-base leading-6 font-semibold">{title}</h2>{description&&<p className="mt-1 text-xs leading-[18px] text-muted-foreground">{description}</p>}</div>{action&&<ActionGroup>{action}</ActionGroup>}</CardHeader>}<CardContent>{children}</CardContent></Card>
}
export function DataState<T>({load,children,empty='暂无记录'}:{load:Load<T>;children:(data:T)=>ReactNode;empty?:string}){
  if(load.loading)return <ViewState kind="loading"/>
  if(load.error)return <ViewState kind={load.errorCode===403?'forbidden':load.error==='暂时无法连接服务'?'connection':'error'} message={load.errorCode===403?undefined:load.error} onRetry={load.reload}/>
  if(load.data===null||(Array.isArray(load.data)&&load.data.length===0))return <ViewState message={empty}/>
  return children(load.data)
}
export function Table({headers,children,className}:{headers:string[];children:ReactNode;className?:string}){return <ShadcnTable className={className}><TableHeader><TableRow>{headers.map((h,i)=><TableHead key={i}>{h}</TableHead>)}</TableRow></TableHeader><TableBody>{children}</TableBody></ShadcnTable>}
export function Status({value}:{value:string|boolean}){
 const state=value===true?'active':value===false?'disabled':value
 const labels:Record<string,string>={active:'已启用',disabled:'已停用',pending:'待配置',success:'成功',failure:'失败',denied:'拒绝',allow:'允许',deny:'禁止'}
 const tone=['active','success','allow'].includes(state)?'good':state==='pending'?'warning':['failure','denied','deny'].includes(state)?'bad':'muted'
 return <span className={'inline-flex items-center gap-2 whitespace-nowrap text-sm '+({good:'text-success',warning:'text-warning',bad:'text-destructive',muted:'text-muted-foreground'}[tone])}><span className="size-[7px] shrink-0 rounded-full bg-current" aria-hidden="true"/>{labels[state]??state}</span>
}
export function Id({value}:{value?:string|null}){return <span className="mono id-text" title={value??undefined}>{value??'—'}</span>}
export function Field({label,help,children}:{label:string;help?:string;children:ReactNode}){const id=useId(),field={labelId:id+"-label",controlId:id+"-control",descriptionId:help?id+"-description":undefined};return <FieldLabelContext.Provider value={field}><div className="field"><Label id={field.labelId} htmlFor={field.controlId} className="leading-5">{label}</Label>{children}{help&&<small id={field.descriptionId}>{help}</small>}</div></FieldLabelContext.Provider>}
export function Form({onSubmit,children,className=''}:{onSubmit:(data:FormData)=>Promise<unknown>|unknown;children:ReactNode;className?:string}){
  function submit(e:FormEvent<HTMLFormElement>){e.preventDefault();void onSubmit(new FormData(e.currentTarget))}
  return <form className={'form '+className} onSubmit={submit}>{children}</form>
}
export function FormButtons({busy,disabled=false,label='保存',cancel}:{busy:boolean;disabled?:boolean;label?:string;cancel?:()=>void}){return <div className="form-buttons">{cancel&&<Button type="button" variant="outline" onClick={cancel}>取消</Button>}<Button type="submit" disabled={busy||disabled}>{busy&&<LoaderCircle className="animate-spin" size={15}/>} {label}</Button></div>}
export function CreateButton({onClick,label='新建',compact=false}:{onClick:()=>void;label?:string;compact?:boolean}){return compact?<InlineAction onClick={onClick}><Plus size={14} aria-hidden="true"/>{label}</InlineAction>:<Button onClick={onClick}><Plus size={16}/>{label}</Button>}
export function Refresh({onClick}:{onClick:()=>void}){return <InlineAction onClick={onClick}><RefreshCw size={14} aria-hidden="true"/>刷新</InlineAction>}
export const value=(data:FormData,key:string)=>String(data.get(key)??'')
export const checked=(data:FormData,key:string)=>data.get(key)==='on'
export const fmt=(s:string|null|undefined)=>s?new Date(s).toLocaleString('zh-CN',{hour12:false}):'—'
export const can=(me:Me,cap:string)=>me.kind==='super'||me.capabilities.includes(cap)
export function Pagination({page,setPage,total,pageSize=20,loading=false,unit='条记录'}:{page:number;setPage:(page:number)=>void;total:number|undefined;pageSize?:number;loading?:boolean;unit?:string}){
  const pages=total===undefined?undefined:Math.max(1,Math.ceil(total/pageSize))
  useEffect(()=>{if(pages!==undefined&&page>pages)setPage(pages)},[page,pages,setPage])
  if(total===undefined)return null
  const current=Math.min(page,pages!)
  const numbers=Array.from(new Set([1,...Array.from({length:5},(_,i)=>current+i-2).filter(p=>p>1&&p<pages!),pages!])).sort((a,b)=>a-b)
  return <div className="list-footer"><span>共 {total} {unit}{total>0?' · 显示 '+((current-1)*pageSize+1)+'–'+Math.min(current*pageSize,total):''}</span><nav aria-label="列表分页" className="pagination"><Button variant="outline" size="icon" aria-label="上一页" disabled={loading||current<=1} onClick={()=>setPage(current-1)}><ChevronLeft size={16}/></Button>{numbers.map((n,i)=><span className="contents" key={n}>{i>0&&n-numbers[i-1]>1&&<span aria-hidden="true">…</span>}<Button variant={n===current?'default':'outline'} size="page" aria-label={'第 '+n+' 页'} aria-current={n===current?'page':undefined} disabled={loading} onClick={()=>setPage(n)}>{n}</Button></span>)}<Button variant="outline" size="icon" aria-label="下一页" disabled={loading||current>=pages!} onClick={()=>setPage(current+1)}><ChevronRight size={16}/></Button></nav></div>
}
