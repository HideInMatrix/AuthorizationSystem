import {dialogOverlay,dialogSurface,dialogTitle,dialogDescription} from './dialog-styles'
import * as Primitive from 'radix-ui/dialog'
import type {ComponentProps} from 'react'
import {cn} from '@/lib/utils'
export const Dialog=Primitive.Root
export const DialogTrigger=Primitive.Trigger
export const DialogClose=Primitive.Close
export function DialogContent({className,...props}:ComponentProps<typeof Primitive.Content>){
  return <Primitive.Portal><Primitive.Overlay className={dialogOverlay}/><Primitive.Content className={cn(dialogSurface,className)} {...props}/></Primitive.Portal>
}
export function DialogTitle(props:ComponentProps<typeof Primitive.Title>){return <Primitive.Title className={dialogTitle} {...props}/>}
export function DialogDescription(props:ComponentProps<typeof Primitive.Description>){return <Primitive.Description className={dialogDescription} {...props}/>}
