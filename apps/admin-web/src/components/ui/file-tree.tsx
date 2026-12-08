import {useCallback,useEffect,useId,useLayoutEffect,useMemo,useRef,useState,type CSSProperties,type KeyboardEvent,type RefObject} from 'react'
import {defaultRangeExtractor,useVirtualizer} from '@tanstack/react-virtual'
import {ChevronRight,File,Folder,FolderOpen,Check as CheckIcon} from 'lucide-react'
import {createFileTreeModel,flattenFileTree,type FileTreeNode} from './file-tree-model'
import './file-tree.css'

const ROW_HEIGHT=34,OVERSCAN=8

type Props<T extends FileTreeNode>={
 nodes:readonly T[]
 selectedId:string|null
 collapsedIds:ReadonlySet<string>
 onCollapsedChange:(ids:Set<string>)=>void
 onSelect:(node:T)=>void
 scrollRef:RefObject<HTMLElement|null>
 label:string
 checkState?:(node:T)=>{checked:boolean;disabled?:boolean;description?:string}
}

// Flat adjacency model + virtual rows. The caller supplies the scroll owner;
// no inner vertical scroll container is created by the tree.
export function FileTree<T extends FileTreeNode>({nodes,selectedId,collapsedIds,onCollapsedChange,onSelect,scrollRef,label,checkState}:Props<T>){
 const model=useMemo(()=>createFileTreeModel(nodes),[nodes])
 const visible=useMemo(()=>flattenFileTree(model,collapsedIds),[model,collapsedIds])
 const indexes=useMemo(()=>new Map(visible.map((entry,index)=>[entry.node.id,index])),[visible])
 const root=useRef<HTMLDivElement>(null),prefix=useId()
 const [margin,setMargin]=useState(0),[focused,setFocused]=useState<string|null>(null)
 const typeahead=useRef({text:'',time:0})
 const focusId=focused&&indexes.has(focused)?focused:selectedId&&indexes.has(selectedId)?selectedId:visible[0]?.node.id
 const focusIndex=focusId===undefined?-1:indexes.get(focusId)??-1
 const getScrollElement=useCallback(()=>scrollRef.current,[scrollRef])
 useLayoutEffect(()=>{
  const host=scrollRef.current,tree=root.current
  if(!host||!tree)return
  const measure=()=>setMargin(tree.getBoundingClientRect().top-host.getBoundingClientRect().top-host.clientTop+host.scrollTop)
  measure()
  const resize=new ResizeObserver(measure)
  resize.observe(host)
  if(tree.parentElement)resize.observe(tree.parentElement)
  // The page entrance transition may briefly translate the tree.
  host.addEventListener('animationend',measure)
  return()=>{resize.disconnect();host.removeEventListener('animationend',measure)}
 },[scrollRef])
 const virtual=useVirtualizer({
  count:visible.length,getScrollElement,estimateSize:()=>ROW_HEIGHT,overscan:OVERSCAN,scrollMargin:margin,
  getItemKey:index=>visible[index].node.id,
  // aria-activedescendant must always refer to a mounted row, even after
  // manual scroll or a selection outside the current virtual window.
  rangeExtractor:range=>Array.from(new Set([...defaultRangeExtractor(range),...(focusIndex>=0?[focusIndex]:[])])).sort((a,b)=>a-b),
 })
 const lastSelected=useRef<string|null>(null)
 useEffect(()=>{
  if(!selectedId||!indexes.has(selectedId))return
  const selectionKey=JSON.stringify([selectedId,model.byId.get(selectedId)?.parentId])
  if(selectionKey===lastSelected.current)return
  lastSelected.current=selectionKey;setFocused(selectedId)
  // Newly created/moved nodes become visible after the data refresh.
  virtual.scrollToIndex(indexes.get(selectedId)!,{align:'auto'})
 },[selectedId,indexes,model,virtual])
 function focus(index:number){
  const entry=visible[Math.max(0,Math.min(visible.length-1,index))]
  if(!entry)return
  setFocused(entry.node.id);virtual.scrollToIndex(indexes.get(entry.node.id)!,{align:'auto'})
 }
 function toggle(id:string){
  const next=new Set(collapsedIds)
  if(next.has(id))next.delete(id);else next.add(id)
  onCollapsedChange(next)
 }
 function key(e:KeyboardEvent<HTMLDivElement>){
  if(e.altKey||e.ctrlKey||e.metaKey||focusIndex<0)return
  const entry=visible[focusIndex]
  switch(e.key){
   case 'ArrowDown':focus(focusIndex+1);break
   case 'ArrowUp':focus(focusIndex-1);break
   case 'Home':focus(0);break
   case 'End':focus(visible.length-1);break
   case 'ArrowRight':
    if(entry.hasChildren){if(collapsedIds.has(entry.node.id))toggle(entry.node.id);else focus(focusIndex+1)}
    break
   case 'ArrowLeft':
    if(entry.hasChildren&&!collapsedIds.has(entry.node.id))toggle(entry.node.id)
    else if(entry.parentId&&indexes.has(entry.parentId))focus(indexes.get(entry.parentId)!)
    break
   case 'Enter':case ' ':if(!checkState?.(entry.node).disabled)onSelect(entry.node);break
   default:{
    if(e.key.length!==1)return
    const now=Date.now(),query=(now-typeahead.current.time<700?typeahead.current.text:'')+e.key.toLocaleLowerCase()
    typeahead.current={text:query,time:now}
    for(let i=1;i<=visible.length;i++){const index=(focusIndex+i)%visible.length;if(visible[index].node.name.toLocaleLowerCase().startsWith(query)){focus(index);break}}
   }
  }
  e.preventDefault()
 }
 const rowId=(id:string)=>prefix+'-'+encodeURIComponent(id)
 return <div ref={root} role="tree" aria-multiselectable={checkState?true:undefined} aria-label={label} aria-activedescendant={focusId?rowId(focusId):undefined} tabIndex={0} onKeyDown={key} data-slot="file-tree" data-visible-count={visible.length} className="file-tree" style={{height:virtual.getTotalSize()}}>
  {virtual.getVirtualItems().map(item=>{
   const entry=visible[item.index],node=entry.node,expanded=entry.hasChildren&&!collapsedIds.has(node.id)
   const check=checkState?.(node)
   const Icon=node.kind==='file'&&!entry.hasChildren?File:expanded?FolderOpen:Folder
   return <div key={item.key} id={rowId(node.id)} role="treeitem" aria-level={entry.depth+1} aria-posinset={entry.posInSet} aria-setsize={entry.setSize} aria-expanded={entry.hasChildren?expanded:undefined} aria-selected={check?undefined:selectedId===node.id} aria-checked={check?.checked} aria-disabled={check?.disabled||undefined} aria-label={node.name} aria-description={check?.description} data-slot="file-tree-item" data-focused={focusId===node.id} data-node-id={node.id} data-check-disabled={check?.disabled||undefined}
    className="file-tree-row" style={{height:ROW_HEIGHT,transform:'translateY('+(item.start-margin)+'px)','--tree-indent':(8+Math.min(entry.depth,16)*16)+'px'} as CSSProperties}
    onClick={()=>{root.current?.focus({preventScroll:true});setFocused(node.id);if(!check?.disabled)onSelect(node)}} title={node.name}>
    <span className="file-tree-toggle" aria-hidden="true" onClick={entry.hasChildren?e=>{e.stopPropagation();root.current?.focus({preventScroll:true});setFocused(node.id);toggle(node.id)}:undefined}>{entry.hasChildren&&<ChevronRight size={15} className={expanded?'file-tree-chevron expanded':'file-tree-chevron'}/>}</span>
    {check&&<span aria-hidden="true" className="file-tree-check" data-checked={check.checked}>{check.checked&&<CheckIcon size={12}/>}</span>}
    <Icon size={16} aria-hidden="true" className="file-tree-icon"/><span className="file-tree-label">{node.name}</span>
    {check?.description&&<span className="file-tree-check-status">{check.description}</span>}
    {entry.hasChildren&&!check&&<span className="file-tree-count" aria-hidden="true">{model.children.get(node.id)?.length}</span>}
   </div>
  })}
 </div>
}
