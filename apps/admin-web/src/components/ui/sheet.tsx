import * as Primitive from 'radix-ui/dialog'
import {createContext,useContext,useLayoutEffect,useRef,type ReactNode} from 'react'
import {X} from 'lucide-react'
import {Button} from './button'

// shadcn Sheet composition: a modal Dialog with a right-hand sliding surface.
const CloseContext=createContext<React.RefObject<(()=>void)|null>|null>(null)
const PortalContext=createContext<React.RefObject<HTMLDivElement|null>|null>(null)
export const useSheetPortal=()=>useContext(PortalContext)
export function Sheet({open,children}:{open:boolean;children:ReactNode}){
 const closeRef=useRef<(()=>void)|null>(null),portalRef=useRef<HTMLDivElement>(null)
 const opener=useRef<HTMLElement|null>(null)
 const contentRef=useRef<HTMLDivElement>(null)
 return <Primitive.Root open={open} onOpenChange={next=>{if(!next)closeRef.current?.()}}>
  <Primitive.Portal>
   <Primitive.Overlay data-slot="sheet-overlay" className="sheet-overlay"/>
   <Primitive.Content ref={contentRef} data-slot="sheet-content" className="sheet-content" onOpenAutoFocus={e=>{e.preventDefault();opener.current=document.activeElement instanceof HTMLElement?document.activeElement:null;contentRef.current?.focus({preventScroll:true})}} onCloseAutoFocus={e=>{e.preventDefault();if(opener.current?.isConnected)opener.current.focus({preventScroll:true});opener.current=null}} onPointerDownOutside={e=>e.preventDefault()} onEscapeKeyDown={e=>{if(contentRef.current?.querySelector('[data-slot=select-trigger][aria-expanded=true], [data-slot=date-picker-trigger][aria-expanded=true], [data-slot=popover-content]:not([data-ending-style])'))e.preventDefault()}}>
    <CloseContext.Provider value={closeRef}><PortalContext.Provider value={portalRef}>{children??<><Primitive.Title className="sr-only">详情</Primitive.Title><Primitive.Description className="sr-only">详情已关闭</Primitive.Description></>}</PortalContext.Provider></CloseContext.Provider>
    <div ref={portalRef} data-slot="sheet-portal"/>
   </Primitive.Content>
  </Primitive.Portal>
 </Primitive.Root>
}
export function SheetDetails({title,description,close,children}:{title:string;description?:string;close:()=>void;children:ReactNode}){
 const closeRef=useContext(CloseContext)
 useLayoutEffect(()=>{if(!closeRef)return;closeRef.current=close;return()=>{if(closeRef.current===close)closeRef.current=null}},[close,closeRef])
 return <section data-slot="inspector" className="inspector">
  <header className="inspector-header"><div className="min-w-0"><Primitive.Title className="sheet-title">{title}</Primitive.Title><Primitive.Description className={description?'note mt-1 break-words':'sr-only'}>{description??'查看或编辑当前对象详情'}</Primitive.Description></div><Primitive.Close asChild><Button variant="ghost" size="icon-sm" aria-label="关闭详情"><X size={18}/></Button></Primitive.Close></header>
  <div className="inspector-body">{children}</div>
 </section>
}
