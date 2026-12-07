import {useSheetPortal} from './sheet'
import * as Primitive from 'radix-ui/dropdown-menu'
import type {ComponentProps} from 'react'
import {cn} from '@/lib/utils'

export const DropdownMenu=Primitive.Root
export const DropdownMenuTrigger=Primitive.Trigger
export function DropdownMenuContent({className,sideOffset=6,...props}:ComponentProps<typeof Primitive.Content>){
 const portal=useSheetPortal()
  return <Primitive.Portal container={portal?.current??undefined}><Primitive.Content data-slot="dropdown-menu-content" align="end" sideOffset={sideOffset} className={cn('floating-surface z-80 min-w-40 max-w-[min(320px,calc(100vw_-_24px))] rounded-xl p-1 text-foreground',className)} {...props}/></Primitive.Portal>
}
export function DropdownMenuItem({className,danger,...props}:ComponentProps<typeof Primitive.Item>&{danger?:boolean}){
  return <Primitive.Item className={cn('flex min-h-9 cursor-pointer items-center gap-2 rounded-lg p-2 text-sm leading-5 outline-none data-[highlighted]:bg-accent data-[disabled]:cursor-not-allowed data-[disabled]:opacity-45 data-[danger]:text-destructive',className)} data-danger={danger||undefined} {...props}/>
}
export function DropdownMenuSeparator(){return <Primitive.Separator className="m-1 h-px bg-border"/>}
