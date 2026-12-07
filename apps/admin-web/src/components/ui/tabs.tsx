import {Tabs as Primitive} from '@base-ui/react/tabs'
import {cn} from '@/lib/utils'
export function Tabs({onValueChange,...props}:Omit<Primitive.Root.Props,'onValueChange'>&{onValueChange?:(value:string)=>void}){
 return <Primitive.Root {...props} onValueChange={v=>{if(typeof v==='string')onValueChange?.(v)}}/>
}
export function TabsList({className,children,...props}:Primitive.List.Props){
 return <Primitive.List data-slot="tabs-list" className={cn('relative mb-5 flex min-w-0 gap-4 overflow-x-auto border-b border-border',className)} {...props}>{children}<Primitive.Indicator data-slot="tabs-indicator" className="tabs-indicator pointer-events-none absolute bottom-0 left-0 h-0.5 w-[var(--active-tab-width)] translate-x-[var(--active-tab-left)] rounded-full bg-foreground transition-[transform,width] duration-200 ease-out"/></Primitive.List>
}
export function TabsTrigger({className,...props}:Primitive.Tab.Props){
 return <Primitive.Tab data-slot="tabs-trigger" className={cn('min-h-10 shrink-0 cursor-pointer whitespace-nowrap px-1 pb-2 pt-2 text-sm text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-[-2px] data-active:font-medium data-active:text-foreground',className)} {...props}/>
}
export function TabsContent({className,...props}:Primitive.Panel.Props){return <Primitive.Panel data-slot="tabs-content" className={cn('panel-enter min-w-0 outline-none',className)} {...props}/>}
