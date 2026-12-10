// Generate only the public business SDK contract from the built server's OpenAPI.
// Fail on unsupported schema constructs rather than emit silently widened types.
import {readFileSync,writeFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import {openapi} from '../../../apps/server/dist/http/openapi.js'
const refs=new Set()
const q=JSON.stringify
function type(s){
 if(s.$ref){const name=s.$ref.split('/').at(-1);refs.add(name);return name}
 if(Object.hasOwn(s,'const'))return q(s.const)
 if(s.enum)return s.enum.map(q).join(' | ')
 if(s.anyOf||s.oneOf)return (s.anyOf??s.oneOf).map(type).join(' | ')
 if(s.type==='array')return 'Array<'+type(s.items)+'>'
 if(s.type==='object'){
  if(s.additionalProperties&&typeof s.additionalProperties==='object'&&!s.properties)return 'Record<string, '+type(s.additionalProperties)+'>'
  if(!s.properties)throw Error('Unsupported object schema')
  const base='{ '+Object.entries(s.properties).map(([k,v])=>q(k)+(s.required?.includes(k)?'':'?')+': '+type(v)).join('; ')+' }'
  const dependencies=Object.entries(s.dependentRequired??{}).map(([key,required])=>'({ '+q(key)+'?: never } | { '+[key,...required].map(k=>q(k)+': '+type(s.properties[k])).join('; ')+' })')
  return [base,...dependencies].join(' & ')
 }
 if(s.type==='integer'||s.type==='number')return 'number'
 if(['string','boolean','null'].includes(s.type))return s.type
 throw Error('Unsupported schema: '+q(s))
}
const entries=[],routeMap={}
for(const [path,methods] of Object.entries(openapi.paths))for(const [method,op] of Object.entries(methods)){
 if(!op.operationId.startsWith('app_')&&op.operationId!=='wecom_workbench_start')continue
 const params=op.parameters.filter(p=>p.in==='path'),query=op.parameters.filter(p=>p.in==='query')
 const body=op.requestBody?.content['application/json'].schema
 const result=op.responses[200].content['application/json'].schema.oneOf[0].properties.data
 const shape=(fields)=>'{ '+fields.map(p=>q(p.name)+(p.required?'':'?')+': '+type(p.schema)).join('; ')+' }'
 entries.push('  '+op.operationId+': { args: { '+[params.length?'params: '+shape(params):'',query.length?'query?: '+shape(query):'',body?'body: '+type(body):''].filter(Boolean).join('; ')+' }; result: '+type(result)+' }')
 routeMap[op.operationId]={method:method.toUpperCase(),path:'/api'+path,params:params.map(p=>p.name),query:query.map(p=>p.name)}
}
const definitions=[]
for(const name of refs){const schema=openapi.components.schemas[name];assert.ok(schema,name);definitions.push('export type '+name+' = '+type(schema))}
const output='// Generated from apps/server/src/http/openapi.ts. Do not edit.\n'+definitions.join('\n')+'\n\nexport interface Operations {\n'+entries.join('\n')+'\n}\n\nexport const routes = '+JSON.stringify(routeMap,null,2)+' as const\n'
const target=new URL('../src/contract.ts',import.meta.url)
if(process.argv.includes('--check'))assert.equal(readFileSync(target,'utf8'),output,'SDK contract changed; regenerate and review')
else writeFileSync(target,output)
console.log('PASS: '+entries.length+' SDK operation contracts')
