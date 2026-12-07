import {cn} from '@/lib/utils'
import {dialogOverlay,dialogSurface,dialogTitle,dialogDescription} from './dialog-styles'
import * as Primitive from 'radix-ui/alert-dialog'
import type {ComponentProps} from 'react'
export const AlertDialog=Primitive.Root
export const AlertDialogCancel=Primitive.Cancel
export const AlertDialogAction=Primitive.Action
export function AlertDialogContent(props:ComponentProps<typeof Primitive.Content>){
  return <Primitive.Portal><Primitive.Overlay className={dialogOverlay}/><Primitive.Content className={dialogSurface} {...props}/></Primitive.Portal>
}
export function AlertDialogTitle(props:ComponentProps<typeof Primitive.Title>){return <Primitive.Title className={dialogTitle} {...props}/>}
export function AlertDialogDescription(props:ComponentProps<typeof Primitive.Description>){return <Primitive.Description className={dialogDescription} {...props}/>}
