import {lazy,useEffect,useRef,useState} from 'react'
import {CalendarDays} from 'lucide-react'
import {Button} from './button'
import {Input} from './input'
import {LazyView} from '../lazy-view'
const Calendar=lazy(()=>import('./calendar').then(m=>({default:m.Calendar})))
import {Popover,PopoverTrigger,PopoverContent} from './popover'

function formatDate(date:Date){
 return String(date.getFullYear()).padStart(4,'0')+'-'+String(date.getMonth()+1).padStart(2,'0')+'-'+String(date.getDate()).padStart(2,'0')
}
function parseDate(value:string){
 if(!/^\d{4}-\d{2}-\d{2}$/.test(value))return undefined
 const [year,month,day]=value.split('-').map(Number)
 if(year<1||month<1||month>12||day<1||day>31)return undefined
 const date=new Date(0)
 date.setHours(0,0,0,0)
 date.setFullYear(year,month-1,day)
 return formatDate(date)===value?date:undefined
}
type Props={name?:string;value?:string;defaultValue?:string;onValueChange?:(value:string)=>void;required?:boolean;disabled?:boolean;utc?:boolean}
export function DatePicker({name,value,defaultValue='',onValueChange,required,disabled,utc=false}:Props){
 const [draft,setDraft]=useState(value??defaultValue),[open,setOpen]=useState(false)
 const selected=parseDate(draft)
 const today=()=>{const now=new Date();return utc?new Date(now.getUTCFullYear(),now.getUTCMonth(),now.getUTCDate()):now}
 const [month,setMonth]=useState(selected??today())
 const input=useRef<HTMLInputElement>(null)
 useEffect(()=>{if(value!==undefined)setDraft(value)},[value])
 function update(next:string){
  setDraft(next)
  input.current?.setCustomValidity(next&&!parseDate(next)?'请输入有效日期，格式为 YYYY-MM-DD。':'')
  if(!next||parseDate(next))onValueChange?.(next)
 }
 function choose(date:Date|undefined){
  const next=date?formatDate(date):''
  update(next);setOpen(false)
 }
 return <div data-slot="date-picker" className="relative min-w-0">
  <Input ref={input} name={name} type="text" inputMode="numeric" autoComplete="off" placeholder="YYYY-MM-DD" value={draft} required={required} disabled={disabled} className="pr-11 tabular-nums" onChange={e=>update(e.target.value)} onBlur={()=>{if(value!==undefined&&draft&&!parseDate(draft)){setDraft(value);input.current?.setCustomValidity('')}}}/>
  <Popover open={open} onOpenChange={next=>{if(next)setMonth(selected??today());setOpen(next)}}>
   <PopoverTrigger render={<Button variant="ghost" size="icon-sm"/>} className="absolute right-0.5 top-0.5" disabled={disabled} aria-label="打开日历" data-slot="date-picker-trigger"><CalendarDays className="size-4 text-muted-foreground"/></PopoverTrigger>
   <PopoverContent aria-label="选择日期">
    {open&&<LazyView label="日历"><Calendar mode="single" today={today()} selected={selected} month={month} onMonthChange={setMonth} onSelect={choose} required={required}/></LazyView>}
    <div className="mt-2 flex justify-between gap-2 border-t border-border pt-2"><Button size="sm" variant="ghost" disabled={required} onClick={()=>choose(undefined)}>清除</Button><Button size="sm" variant="outline" onClick={()=>choose(today())}>今天</Button></div>
   </PopoverContent>
  </Popover>
 </div>
}
