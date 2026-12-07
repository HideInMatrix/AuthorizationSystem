import {useSheetPortal} from './sheet'
import {Children,isValidElement,type ReactNode,useContext} from 'react'
import {Select as Primitive} from '@base-ui/react/select'
import {Check,ChevronDown,ChevronUp} from 'lucide-react'
import {cva,type VariantProps} from 'class-variance-authority'
import {cn} from '@/lib/utils'
import {FieldLabelContext} from '../field-context'

// shadcn/ui Base Select composition, adapted to our UnoCSS tokens.
// https://ui.shadcn.com/docs/components/base/select
const triggerVariants=cva(
 'relative flex w-full min-w-0 cursor-pointer select-none items-center justify-between gap-2 rounded-lg border text-left text-sm font-normal transition-colors outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/25 data-disabled:cursor-not-allowed data-disabled:opacity-50',
 {variants:{
   variant:{default:'border-input bg-background text-foreground shadow-[0_1px_2px_#18181b08] hover:border-ring/50',ghost:'border-transparent bg-transparent text-muted-foreground hover:bg-accent hover:text-foreground data-popup-open:bg-accent'},
   size:{default:'h-9 px-3',sm:'h-8 px-2.5',compact:'h-7 rounded-md px-2 text-xs'}
 },defaultVariants:{variant:'default',size:'default'}}
)
export function SelectTrigger({className,variant,size,children,...props}:Primitive.Trigger.Props&VariantProps<typeof triggerVariants>){
 return <Primitive.Trigger data-slot="select-trigger" data-size={size??'default'} className={cn(triggerVariants({variant,size}),className)} {...props}>{children}<Primitive.Icon><ChevronDown aria-hidden="true" className="size-4 shrink-0 text-muted-foreground opacity-75"/></Primitive.Icon></Primitive.Trigger>
}
export function SelectContent({children}: {children:ReactNode}){
 const portal=useSheetPortal()
 return <Primitive.Portal container={portal??undefined}><Primitive.Positioner sideOffset={5} align="start" alignItemWithTrigger={false} className="isolate z-100"><Primitive.Popup data-slot="select-content" className="floating-surface relative max-h-[min(320px,var(--available-height))] w-[var(--anchor-width)] min-w-36 overflow-auto rounded-xl p-1 text-popover-foreground outline-none"><Primitive.ScrollUpArrow className="sticky top-0 z-1 flex justify-center bg-popover py-1"><ChevronUp className="size-4"/></Primitive.ScrollUpArrow><Primitive.List>{children}</Primitive.List><Primitive.ScrollDownArrow className="sticky bottom-0 z-1 flex justify-center bg-popover py-1"><ChevronDown className="size-4"/></Primitive.ScrollDownArrow></Primitive.Popup></Primitive.Positioner></Primitive.Portal>
}
type ItemProps={value:string;children:ReactNode;disabled?:boolean}
export function SelectItem({value,children,disabled}:ItemProps){
 return <Primitive.Item value={value} disabled={disabled} data-slot="select-item" data-value={value} className="relative flex min-h-8 w-full cursor-default select-none items-center gap-2 rounded-md py-1.5 pl-2 pr-8 text-sm outline-none data-highlighted:bg-accent data-selected:font-medium focus-visible:outline-none data-disabled:opacity-40"><Primitive.ItemText className="min-w-0 flex-1 break-words">{children}</Primitive.ItemText><Primitive.ItemIndicator className="absolute right-2 flex size-4 items-center justify-center"><Check className="size-4"/></Primitive.ItemIndicator></Primitive.Item>
}
type Common={children:ReactNode;name?:string;required?:boolean;disabled?:boolean;className?:string;'aria-label'?:string;placeholder?:string;size?:'default'|'sm'|'compact';variant?:'default'|'ghost'}
type Props=Common&({multiple?:false;value?:string;defaultValue?:string;onValueChange?:(v:string)=>void}|{multiple:true;value?:string[];defaultValue?:string[];onValueChange?:(v:string[])=>void})
export function Select(props:Props){
 const {children,name,required,disabled,className,placeholder='请选择',size,variant}=props
 const field=useContext(FieldLabelContext)
 const items=Children.toArray(children).filter(isValidElement<ItemProps>).map(el=>({value:el.props.value,label:el.props.children}))
 const trigger=<SelectTrigger size={size} variant={variant} aria-label={props['aria-label']} id={field?.controlId} aria-describedby={field?.descriptionId} aria-labelledby={props['aria-label']?undefined:field?.labelId} data-field-name={name}><Primitive.Value placeholder={placeholder} className="min-w-0 flex-1 truncate text-left data-placeholder:text-muted-foreground">{!props.multiple&&props.value===''&&!required?items.find(item=>item.value==='')?.label:undefined}</Primitive.Value></SelectTrigger>
 const content=<SelectContent>{children}</SelectContent>
 return <div data-slot="select-field" className={cn('min-w-0',className)}>{props.multiple
  ?<Primitive.Root<string,true> multiple name={name} required={required} disabled={disabled} items={items} value={props.value} defaultValue={props.defaultValue??[]} onValueChange={props.onValueChange}>{trigger}{content}</Primitive.Root>
  :<Primitive.Root<string> name={name} required={required} disabled={disabled} items={items} value={props.value} defaultValue={props.defaultValue??items[0]?.value??''} onValueChange={v=>props.onValueChange?.(v??'')}>{trigger}{content}</Primitive.Root>}</div>
}
