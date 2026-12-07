import {useSheetPortal} from './sheet'
import {Popover as Primitive} from '@base-ui/react/popover'
import {cn} from '@/lib/utils'
export const Popover=Primitive.Root
export const PopoverTrigger=Primitive.Trigger
export const PopoverClose=Primitive.Close
export function PopoverContent({className,children,...props}:Primitive.Popup.Props){
 const portal=useSheetPortal()
 return <Primitive.Portal container={portal??undefined}><Primitive.Positioner sideOffset={6} align="start" className="z-100 isolate"><Primitive.Popup data-slot="popover-content" className={cn('floating-surface max-w-[calc(100vw_-_24px)] max-h-[var(--available-height)] overflow-auto rounded-xl p-3 text-popover-foreground outline-none',className)} {...props}>{children}</Primitive.Popup></Primitive.Positioner></Primitive.Portal>
}
