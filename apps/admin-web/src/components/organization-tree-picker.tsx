import {ViewState} from './view-state'
import {useCallback,useMemo,useRef,useState} from 'react'
import {X} from 'lucide-react'
import {Dialog,DialogContent,DialogTitle,DialogDescription} from './ui/dialog'
import {Button} from './ui/button'
import {Input} from './ui/input'
import {FileTree} from './ui/file-tree'
import {createFileTreeModel,filterFileTree,inheritedFileTreeIds} from './ui/file-tree-model'
import type {Organization} from '../lib/types'
import './organization-tree-picker.css'

type Props={
 organizations:readonly Organization[]
 selectedIds:readonly string[]
 inherit?:boolean
 title:string
 confirmLabel?:string
 onClose:()=>void
 onConfirm:(ids:string[])=>Promise<boolean>
 busy?:boolean
}

// Mount for each dialog opening. The snapshot protects independently granted
// descendants; inherited-only nodes never become direct grants by accident.
export function OrganizationTreePicker({organizations,selectedIds,inherit=false,title,confirmLabel='确认选择',onClose,onConfirm,busy=false}:Props){
 const [original]=useState(()=>new Set(selectedIds))
 const [selected,setSelected]=useState(()=>new Set(selectedIds))
 const [query,setQuery]=useState('')
 const [collapsed,setCollapsed]=useState<Set<string>>(()=>new Set())
 const scroll=useRef<HTMLDivElement>(null)
 const [scrollReady,setScrollReady]=useState(false)
 const attachScroll=useCallback((node:HTMLDivElement|null)=>{scroll.current=node;setScrollReady(!!node)},[])
 const model=useMemo(()=>createFileTreeModel(organizations),[organizations])
 const filtered=useMemo(()=>filterFileTree(model,query),[model,query])
 const inherited=useMemo(()=>inherit?inheritedFileTreeIds(model,selected):new Set<string>(),[model,selected,inherit])
 const added=[...selected].filter(id=>!original.has(id)).length,removed=[...original].filter(id=>!selected.has(id)).length
 const changed=added+removed>0,tooMany=added>500||removed>500
 const selectedNodes=useMemo(()=>[...selected].map(id=>model.byId.get(id)).filter((node):node is Organization=>!!node),[model,selected])
 function toggle(node:Organization){
  if(busy||!selected.has(node.id)&&inherited.has(node.id))return
  setSelected(previous=>{
   const next=new Set(previous)
   if(next.has(node.id))next.delete(node.id)
   else{
    next.add(node.id)
    if(inherit){const implicit=inheritedFileTreeIds(model,next);for(const id of next)if(implicit.has(id)&&!original.has(id))next.delete(id)}
   }
   return next
  })
 }
 function search(value:string){setQuery(value);setCollapsed(new Set());scroll.current?.scrollTo({top:0})}
 const inheritedCount=[...inherited].filter(id=>!selected.has(id)).length
 return <Dialog open onOpenChange={open=>{if(!open&&!busy)onClose()}}>
  <DialogContent className="organization-picker" onEscapeKeyDown={e=>{if(busy)e.preventDefault()}} onPointerDownOutside={e=>{if(busy)e.preventDefault()}}>
   <div className="organization-picker-heading"><DialogTitle>{title}</DialogTitle><Button variant="ghost" size="icon-sm" aria-label="关闭组织选择" disabled={busy} onClick={onClose}><X size={17}/></Button></div>
   <DialogDescription>{inherit?'选择直接授权节点，下级自动继承；已存在的独立子节点授权保留。':'勾选需要关联的组织节点。'}</DialogDescription>
   <Input leadingIcon="search" aria-label="搜索组织名称或 ID" placeholder="搜索组织名称或 ID" value={query} disabled={busy} onChange={e=>search(e.target.value)}/>
   <div className="organization-picker-toolbar"><span className="note">组织树</span><div className="action-group"><Button variant="inline" size="compact" disabled={busy} onClick={()=>setCollapsed(new Set())}>全部展开</Button><Button variant="inline" size="compact" disabled={busy} onClick={()=>setCollapsed(new Set(filtered.map(n=>n.id)))}>全部折叠</Button></div></div>
   <div ref={attachScroll} className="organization-picker-tree" data-slot="organization-picker-scroll">
    {!scrollReady?null:filtered.length?<FileTree nodes={filtered} selectedId={null} collapsedIds={collapsed} onCollapsedChange={setCollapsed} onSelect={toggle} scrollRef={scroll} label="授权组织树" checkState={node=>({checked:selected.has(node.id)||inherited.has(node.id),disabled:busy||!selected.has(node.id)&&inherited.has(node.id),description:selected.has(node.id)?inherit?'直接授权':'已选择':inherited.has(node.id)?'继承授权':undefined})}/>:<ViewState message="暂无匹配组织"/>}
   </div>
   <div className="organization-picker-toolbar"><span role="status">已选 {selected.size} 个组织{inherit&&inheritedCount>0?' · '+inheritedCount+' 个下级继承':''}</span><Button variant="inline" size="compact" disabled={busy||!selected.size} onClick={()=>setSelected(new Set())}>清空</Button></div>
   <div className="organization-picker-selected">
    {selectedNodes.map(node=><span key={node.id} className="organization-picker-chip"><span title={node.name}>{node.name}</span><Button variant="ghost" size="icon-xs" aria-label={'移除 '+node.name} disabled={busy} onClick={()=>toggle(node)}><X size={12}/></Button></span>)}
    {!selected.size&&<span className="note">尚未选择组织</span>}
   </div>
   {tooMany&&<p role="alert" className="note danger-text">单次最多新增或撤销 500 个直接授权，请分批保存。</p>}
   <div className="dialog-actions"><Button variant="secondary" disabled={busy} onClick={onClose}>取消</Button><Button disabled={busy||!changed||tooMany} className="center-config-primary" onClick={async()=>{if(await onConfirm([...selected]))onClose()}}>{busy?'保存中…':confirmLabel}</Button></div>
  </DialogContent>
 </Dialog>
}
