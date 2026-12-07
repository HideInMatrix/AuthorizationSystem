import {useId,type ReactNode} from 'react'
import {SlidersHorizontal,ChevronDown} from 'lucide-react'
import {Button} from './ui/button'
import {Tabs,TabsList,TabsTrigger,TabsContent} from './ui/tabs'

import {Sheet,SheetDetails} from './ui/sheet'

// The list remains mounted at its full width while its modal detail is open.
export function TaskLayout({list,detail}:{list:ReactNode;detail?:ReactNode}){
 return <div className="task-layout"><div className="task-list">{list}</div><Sheet open={!!detail}>{detail}</Sheet></div>
}
export const Inspector=SheetDetails
export function FilterDisclosure({open,onOpenChange,count,clear,children}:{open:boolean;onOpenChange:(v:boolean)=>void;count:number;clear:()=>void;children:ReactNode}){
 const id=useId()
 return <div className="filter-disclosure"><div className="flex flex-wrap items-center gap-2"><Button variant="outline" aria-expanded={open} aria-controls={id} onClick={()=>onOpenChange(!open)}><SlidersHorizontal size={15}/>高级筛选{count>0&&<span className="rounded bg-accent px-1.5 text-xs tabular-nums">{count}</span>}<ChevronDown size={14} className={open?'rotate-180 transition-transform':'transition-transform'}/></Button>{count>0&&<Button variant="inline" size="compact" onClick={clear}>清除筛选</Button>}</div><div id={id} hidden={!open}>{open&&<div className="filter-fields panel-enter">{children}</div>}</div></div>
}
export function SettingsLayout({value,onValueChange,items,children}:{value:string;onValueChange:(v:string)=>void;items:{id:string;label:string;description?:string}[];children:ReactNode}){
 return <Tabs value={value} onValueChange={onValueChange} orientation="vertical" className="settings-layout"><TabsList className="settings-nav" aria-label="设置分类">{items.map(item=><TabsTrigger key={item.id} value={item.id} aria-label={item.label} className="settings-nav-item">{item.label}{item.description&&<span className="note block">{item.description}</span>}</TabsTrigger>)}</TabsList><TabsContent value={value} className="settings-content">{children}</TabsContent></Tabs>
}
