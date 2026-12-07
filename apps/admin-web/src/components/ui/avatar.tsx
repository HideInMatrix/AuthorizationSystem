import * as Primitive from 'radix-ui/avatar'
export function Avatar({name}:{name:string}){
  return <Primitive.Root className="inline-flex size-7 shrink-0 items-center justify-center rounded-full bg-accent text-xs font-semibold text-foreground" aria-hidden="true"><Primitive.Fallback>{Array.from(name.trim())[0]?.toUpperCase()||'U'}</Primitive.Fallback></Primitive.Root>
}
