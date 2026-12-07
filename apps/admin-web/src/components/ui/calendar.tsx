import {DayPicker,type DayPickerProps,getDefaultClassNames} from 'react-day-picker'
import {zhCN} from 'date-fns/locale'
import {ChevronLeft,ChevronRight,ChevronDown} from 'lucide-react'
import {cn} from '@/lib/utils'
import 'react-day-picker/style.css'

// DayPicker composition follows the shadcn Calendar and T3 Code calendar primitive.
export function Calendar({className,classNames,...props}:DayPickerProps){
 const defaults=getDefaultClassNames()
 return <DayPicker data-slot="calendar" locale={zhCN} showOutsideDays fixedWeeks animate className={cn('auth-calendar',className)}
  classNames={{
   ...defaults,
   months:cn(defaults.months,'relative flex gap-2'),
   month_caption:cn(defaults.month_caption,'flex h-9 items-center justify-center text-sm font-medium'),
   month_grid:cn(defaults.month_grid,'w-full border-collapse'),
   nav:cn(defaults.nav,'absolute top-0 flex w-full justify-between'),
   button_previous:cn(defaults.button_previous,'grid size-8 cursor-pointer place-items-center rounded-lg hover:bg-accent'),
   button_next:cn(defaults.button_next,'grid size-8 cursor-pointer place-items-center rounded-lg hover:bg-accent'),
   weekday:cn(defaults.weekday,'size-9 text-center text-xs font-normal text-muted-foreground'),
   day:cn(defaults.day,'size-9 p-0 text-center'),
   day_button:cn(defaults.day_button,'relative grid size-9 cursor-pointer place-items-center rounded-lg text-sm font-normal hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring/40 focus-visible:outline-none'),
   selected:cn(defaults.selected,'[&>button]:bg-primary [&>button]:text-primary-foreground [&>button]:font-medium'),
   today:cn(defaults.today,'[&>button]:font-semibold'),
   outside:cn(defaults.outside,'text-muted-foreground opacity-50'),
   disabled:cn(defaults.disabled,'opacity-40'),
   ...classNames,
  }}
  components={{Chevron:({orientation,className})=>orientation==='left'?<ChevronLeft className={cn('size-4',className)}/>:orientation==='right'?<ChevronRight className={cn('size-4',className)}/>:<ChevronDown className={cn('size-4',className)}/>}}
  {...props}/>
}
