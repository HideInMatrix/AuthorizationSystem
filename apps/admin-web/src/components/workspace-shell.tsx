import {createContext,useContext,useEffect,useLayoutEffect,useRef,useState,type CSSProperties,type ReactNode,type PointerEvent} from 'react'
import {PanelLeft} from 'lucide-react'
import {Button} from './ui/button'

const WorkspaceScrollContext=createContext<React.RefObject<HTMLDivElement|null>|null>(null)
export function useWorkspaceScroll(){return useContext(WorkspaceScrollContext)}
export function useWorkspaceView(viewKey:string){
 const scroll=useContext(WorkspaceScrollContext)
 useLayoutEffect(()=>{scroll?.current?.scrollTo(0,0)},[scroll,viewKey])
}
const WIDTH_KEY='authsys:sidebar-width',OPEN_KEY='authsys:sidebar-open'
const DEFAULT_WIDTH=248,MIN_WIDTH=208,MAX_WIDTH=360
const clamp=(value:number)=>Math.min(MAX_WIDTH,Math.max(MIN_WIDTH,value))
function readPreference(key:string){try{return localStorage.getItem(key)}catch{return null}}
function persist(key:string,value:string){try{localStorage.setItem(key,value)}catch{/* UI preference is optional. */}}
function useNarrow(){
 const [narrow,setNarrow]=useState(()=>matchMedia('(max-width: 900px)').matches)
 useEffect(()=>{const media=matchMedia('(max-width: 900px)'),change=()=>setNarrow(media.matches);media.addEventListener('change',change);return()=>media.removeEventListener('change',change)},[])
 return narrow
}
// Inspired by T3 Code's SidebarProvider/SidebarRail: width, presence and scroll
// belong to the shell, not to individual business pages.
export function WorkspaceShell({navigationKey,sidebar,header,children}:{navigationKey:string;sidebar:ReactNode;header:(control:ReactNode)=>ReactNode;children:ReactNode}){
 const narrow=useNarrow()
 const [width,setWidth]=useState(()=>clamp(Number(readPreference(WIDTH_KEY))||DEFAULT_WIDTH))
 const [expanded,setExpanded]=useState(()=>readPreference(OPEN_KEY)!=='false')
 const [mobileOpen,setMobileOpen]=useState(false),[dragging,setDragging]=useState(false)
 const [paintedKey,setPaintedKey]=useState<string|null>(null)
 const drag=useRef<{x:number;width:number}|null>(null)
 const scroll=useRef<HTMLDivElement>(null),toggle=useRef<HTMLButtonElement>(null),sidebarRef=useRef<HTMLElement>(null)
 const open=narrow?mobileOpen:expanded
 useEffect(()=>{if(!dragging)persist(WIDTH_KEY,String(width))},[width,dragging])
 useEffect(()=>{persist(OPEN_KEY,String(expanded))},[expanded])
 useEffect(()=>{setMobileOpen(false);scroll.current?.scrollTo(0,0);let second=0;const first=requestAnimationFrame(()=>{second=requestAnimationFrame(()=>setPaintedKey(navigationKey))});return()=>{cancelAnimationFrame(first);cancelAnimationFrame(second)}},[navigationKey])
 useEffect(()=>{if(!mobileOpen)return;sidebarRef.current?.querySelector<HTMLButtonElement>('button')?.focus();function close(e:KeyboardEvent){if(e.key==='Escape'){setMobileOpen(false);toggle.current?.focus()}}window.addEventListener('keydown',close);return()=>window.removeEventListener('keydown',close)},[mobileOpen])
 function toggleSidebar(){if(narrow)setMobileOpen(v=>!v);else setExpanded(v=>!v)}
 function startDrag(e:PointerEvent<HTMLDivElement>){if(e.button!==0)return;drag.current={x:e.clientX,width};e.currentTarget.setPointerCapture(e.pointerId);setDragging(true)}
 function moveDrag(e:PointerEvent<HTMLDivElement>){if(drag.current)setWidth(clamp(drag.current.width+e.clientX-drag.current.x))}
 function endDrag(){drag.current=null;setDragging(false)}
 const control=<Button ref={toggle} variant="ghost" size="icon-sm" aria-label={open?'收起侧栏':'展开侧栏'} aria-expanded={open} aria-controls="workspace-sidebar" title={open?'收起侧栏':'展开侧栏'} onClick={toggleSidebar}><PanelLeft size={17}/></Button>
 return <div className="app-shell" data-sidebar-open={open} data-sidebar-mobile={narrow} data-panel-animations={!dragging&&paintedKey===navigationKey} data-sidebar-dragging={dragging} style={{'--sidebar-width':width+'px'} as CSSProperties}>
  {narrow&&open&&<div className="sidebar-backdrop" onClick={()=>{setMobileOpen(false);toggle.current?.focus()}} aria-hidden="true"/>}
  <aside ref={sidebarRef} className="sidebar" id="workspace-sidebar" inert={!open} aria-label="主导航">
   <div className="sidebar-inner">{sidebar}</div>
   {!narrow&&open&&<div className="sidebar-rail" role="separator" aria-label="调整侧栏宽度" aria-orientation="vertical" aria-valuemin={MIN_WIDTH} aria-valuemax={MAX_WIDTH} aria-valuenow={width} tabIndex={0} onPointerDown={startDrag} onPointerMove={moveDrag} onPointerUp={endDrag} onLostPointerCapture={endDrag} onDoubleClick={()=>setWidth(DEFAULT_WIDTH)} onKeyDown={e=>{if(['ArrowLeft','ArrowRight','Home','End'].includes(e.key)){e.preventDefault();setWidth(v=>e.key==='Home'?MIN_WIDTH:e.key==='End'?MAX_WIDTH:clamp(v+(e.key==='ArrowLeft'?-16:16)))}}}/>}
  </aside>
  <div className="workspace" data-slot="sidebar-inset">{header(control)}<div className="workspace-scroll" ref={scroll} inert={narrow&&open}><WorkspaceScrollContext.Provider value={scroll}><main className="main-content panel-enter" key={navigationKey}>{children}</main></WorkspaceScrollContext.Provider></div></div>
 </div>
}
