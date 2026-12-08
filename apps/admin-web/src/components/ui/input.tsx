import {Search} from 'lucide-react'
import {useContext,type ComponentProps } from 'react'
import { cn } from '@/lib/utils'
import {FieldLabelContext} from '../field-context'
export const controlStyles = 'w-full min-w-0 rounded-lg border border-input bg-background text-foreground pl-3 pr-3 text-sm font-normal shadow-[0_1px_2px_#18181b08] placeholder:text-muted-foreground hover:not-disabled:border-[#a1a1aa] focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/25 focus-visible:outline-none disabled:bg-accent disabled:opacity-60 transition-colors duration-150 ease-out'
export function Input({className,leadingIcon,...props}:ComponentProps<'input'>&{leadingIcon?:'search'}){
 const field=useContext(FieldLabelContext)
 const input=<input id={field?.controlId} aria-describedby={field?.descriptionId} data-slot="input" className={cn(controlStyles,'h-9 py-[7px]',leadingIcon&&'pl-9',leadingIcon?undefined:className)} {...props}/>
 return leadingIcon?<span data-slot="input-with-icon" className={cn('relative block min-w-0',className)}><Search aria-hidden="true" className="pointer-events-none absolute left-3 top-2.5 size-4 text-muted-foreground"/>{input}</span>:input
}
