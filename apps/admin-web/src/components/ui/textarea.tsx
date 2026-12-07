import {useContext,type ComponentProps } from 'react'
import { cn } from '@/lib/utils'
import { controlStyles } from './input'
import {FieldLabelContext} from '../field-context'
export function Textarea({className,...props}:ComponentProps<'textarea'>){
 const field=useContext(FieldLabelContext)
 return <textarea id={field?.controlId} aria-describedby={field?.descriptionId} data-slot="textarea" className={cn(controlStyles,'min-h-22 resize-y py-2',className)} {...props}/>
}
