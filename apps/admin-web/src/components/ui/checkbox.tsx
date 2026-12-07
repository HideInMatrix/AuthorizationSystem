import {Checkbox as Primitive} from '@base-ui/react/checkbox'
import {Check as CheckIcon} from 'lucide-react'
import {useId} from 'react'
import {Label} from './label'
import {cn} from '@/lib/utils'

// shadcn/ui Base Checkbox composition; Base UI owns the form input and keyboard semantics.
export function Checkbox({className,...props}:Primitive.Root.Props){
 return <Primitive.Root data-slot="checkbox" className={cn('inline-flex size-4 shrink-0 cursor-pointer items-center justify-center rounded-[5px] border border-input bg-background shadow-[0_1px_2px_#18181b08] transition-colors focus-visible:ring-2 focus-visible:ring-ring/30 focus-visible:outline-none data-checked:border-primary data-checked:bg-primary data-checked:text-primary-foreground data-disabled:cursor-not-allowed data-disabled:opacity-50',className)} {...props}><Primitive.Indicator className="flex items-center justify-center"><CheckIcon aria-hidden="true" className="size-3"/></Primitive.Indicator></Primitive.Root>
}
export function Check({label,...props}:Primitive.Root.Props&{label:string}){
 const id=useId()
 return <div data-slot="check-field" className="flex min-h-6 items-center gap-2 text-sm font-normal text-foreground"><Checkbox {...props} id={id+"-control"} aria-label={props['aria-label']??label} aria-labelledby={props['aria-label']?undefined:id} data-field-name={props.name} data-field-value={props.value??'on'}/><Label id={id} htmlFor={id+"-control"} className="cursor-pointer font-normal leading-5">{label}</Label></div>
}
