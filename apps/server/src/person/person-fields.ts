import { createHmac, createHash } from 'node:crypto'
import {normalizeEmail} from '#src/account/email'

export const FIELD_TYPES = ['text','number','date','datetime','single_select','multi_select','boolean'] as const
export type FieldType = typeof FIELD_TYPES[number]
export type FieldValue = string | number | boolean | string[] | null
export type FieldRule = { id: bigint; code: string; name: string; type: string; required: boolean; uniqueEnabled: boolean; enabled: boolean; options: unknown; sort: number }
export type FieldOption = { code: string; name: string }
export const BASE_FIELDS = ['name','mobile','idCard','email'] as const
export const BASE_FIELD_NAMES=['姓名','手机号','身份证号','邮箱'] as const
export type BaseField = typeof BASE_FIELDS[number]
const reserved = new Set(['id','personId','status','extraFields','createdAt','updatedAt','createdAppId','createdBy','updatedAppId','updatedBy','__proto__','constructor','prototype'])
export const isBase = (code: string): code is BaseField => BASE_FIELDS.some(x=>x===code)

/** One plan for every registration channel. Password credentials need a
 * unique login identifier, not another mandatory profile field. */
export const LOGIN_FIELDS=['email','mobile'] as const
type RegistrationRule=Pick<FieldRule,'code'|'name'|'type'|'enabled'|'required'|'uniqueEnabled'|'sort'>
export function registrationFieldPlan<T extends RegistrationRule>(rules:readonly T[],writable:ReadonlySet<string>){
  const enabled=rules.filter(f=>f.enabled),fields=enabled.filter(f=>writable.has(f.code)).sort((a,b)=>a.sort-b.sort||a.code.localeCompare(b.code))
  const missingWriteFields=enabled.filter(f=>f.required&&!writable.has(f.code)).map(f=>({code:f.code,name:f.name}))
  const loginFields=LOGIN_FIELDS.flatMap(code=>fields.filter(f=>f.code===code&&f.type==='text'&&f.uniqueEnabled).map(f=>({code,name:f.name})))
  return {ready:missingWriteFields.length===0,missingWriteFields,loginFields,fields}
}
export function registrationFieldStatus(rules:readonly RegistrationRule[],writable:ReadonlySet<string>){
  const {ready,missingWriteFields,loginFields}=registrationFieldPlan(rules,writable)
  return {ready,missingWriteFields,loginFields,verifiedMobileAvailable:rules.some(f=>f.code==='mobile'&&f.enabled&&writable.has(f.code))}
}

export class PersonError extends Error {
  constructor(readonly code: string, readonly field?: string) {
    super(code)
    this.name = 'PersonError'
  }
}

export function validateCode(code: string) {
  if (typeof code !== 'string' || !/^[a-zA-Z][a-zA-Z0-9_]{0,63}$/.test(code) || reserved.has(code)) throw new PersonError('INVALID_FIELD_CODE')
}
export function validateRule(rule: FieldRule): void {
  validateCode(rule.code)
  if (typeof rule.name !== 'string' || !rule.name.trim() || rule.name.length>200 ||
      !FIELD_TYPES.some(x=>x===rule.type) || !Number.isSafeInteger(rule.sort) || Math.abs(rule.sort)>2147483647 ||
      typeof rule.required !== 'boolean' || typeof rule.enabled !== 'boolean' || typeof rule.uniqueEnabled !== 'boolean') throw new PersonError('INVALID_FIELD_RULE',rule.code)
  if (isBase(rule.code) && (rule.type !== 'text' || !rule.enabled)) throw new PersonError('INVALID_FIELD_RULE',rule.code)
  if(rule.code==='email'&&!rule.uniqueEnabled)throw new PersonError('INVALID_FIELD_RULE',rule.code)
  if (rule.uniqueEnabled && (!rule.enabled || ['boolean','multi_select'].includes(rule.type))) throw new PersonError('INVALID_FIELD_RULE',rule.code)
  if (rule.required && !rule.enabled) throw new PersonError('INVALID_FIELD_RULE',rule.code)
  if (['single_select','multi_select'].includes(rule.type)) {
    if (!Array.isArray(rule.options) || !rule.options.length || rule.options.length>500) throw new PersonError('INVALID_FIELD_OPTIONS',rule.code)
    const codes = new Set<string>()
    for (const option of rule.options) {
      if (!option || Object.keys(option).some(k=>!['code','name'].includes(k)) || typeof option.code!=='string' || !/^[a-zA-Z0-9_-]{1,64}$/.test(option.code) ||
          typeof option.name!=='string' || !option.name.trim() || option.name.length>200 || codes.has(option.code)) throw new PersonError('INVALID_FIELD_OPTIONS',rule.code)
      codes.add(option.code)
    }
  } else if (rule.options !== null) throw new PersonError('INVALID_FIELD_OPTIONS',rule.code)
}
function dateValid(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const t=new Date(value+'T00:00:00.000Z')
  return Number.isFinite(t.getTime()) && t.toISOString().slice(0,10)===value
}

export function normalize(rule: FieldRule, raw: unknown): FieldValue {
  const fail=()=>{throw new PersonError('FIELD_VALIDATION_FAILED',rule.code)}
  if (raw===null) return null
  switch(rule.type) {
    case 'text': {
      if (typeof raw!=='string' || raw.length>10000 || raw.includes('\u0000')) return fail()
      if(rule.code==='email')return raw.trim()?normalizeEmail(raw)??fail():null
      return raw.trim() || null
    }
    case 'number': {
      // Exact decimal representation; safe integer JSON numbers are accepted as a convenience.
      const input=typeof raw==='number' && Number.isSafeInteger(raw)?String(raw):raw
      if (typeof input!=='string' || !/^-?\d{1,18}(\.\d{1,12})?$/.test(input)) return fail()
      const [whole,fraction='']=input.replace(/^-/,'').split('.')
      const integer=whole.replace(/^0+(?=\d)/,'')
      const decimal=fraction.replace(/0+$/,'')
      return (input.startsWith('-')&&(integer!=='0'||decimal)?'-':'')+integer+(decimal?'.'+decimal:'')
    }
    case 'date': return typeof raw==='string' && dateValid(raw)?raw:fail()
    case 'datetime': {
      if (typeof raw!=='string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?(Z|[+-]\d{2}:\d{2})$/.test(raw) ||
          !dateValid(raw.slice(0,10)) || !Number.isFinite(Date.parse(raw)) || Number(raw.slice(11,13))>23) return fail()
      return new Date(raw).toISOString()
    }
    case 'boolean': return typeof raw==='boolean'?raw:fail()
    case 'single_select':
      return typeof raw==='string' && (rule.options as FieldOption[]).some(o=>o.code===raw)?raw:fail()
    case 'multi_select':
      if (!Array.isArray(raw) || raw.some(v=>typeof v!=='string'||!(rule.options as FieldOption[]).some(o=>o.code===v)) || new Set(raw).size!==raw.length) return fail()
      return raw.length?[...raw].sort():null
    default: return fail()
  }
}

export class UniqueKeys {
  private readonly key: Buffer
  readonly prefix: string
  constructor(secret: string | undefined) {
    if (!secret || !/^[0-9a-fA-F]{64}$/.test(secret)) throw new Error('PERSON_UNIQUE_KEY must be a persistent 32-byte hex secret')
    this.key=Buffer.from(secret,'hex')
    this.prefix=createHash('sha256').update(this.key).digest('hex').slice(0,32)+':'
  }
  value(rule: FieldRule, value: FieldValue): string {
    if (value===null) throw new Error('Empty unique value')
    return this.prefix+createHmac('sha256',this.key).update(JSON.stringify([rule.id.toString(),value])).digest('hex')
  }
}
