import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {gzipSync} from 'node:zlib'

const root=process.argv[2]??fileURLToPath(new URL('../dist/',import.meta.url))
const report=JSON.parse(readFileSync(join(root,'.vite/bundle-report.json'),'utf8'))
const manifest=JSON.parse(readFileSync(join(root,'.vite/manifest.json'),'utf8'))
const chunks=new Map(report.chunks.map(c=>[c.file,c]))
const sizes=new Map(report.chunks.map(c=>{const code=readFileSync(join(root,c.file));return [c.file,{bytes:code.length,gzip:gzipSync(code).length}]}))
function closure(file,seen=new Set()){
 if(seen.has(file))return seen
 assert.ok(chunks.has(file),'Missing JS chunk: '+file)
 seen.add(file)
 for(const child of chunks.get(file).imports)closure(child,seen)
 return seen
}
const routes=['organization','persons','config','applications','auth-providers','administrators','audit','my-account'].map(name=>'src/pages/'+name+'.tsx')
const calendar='src/components/ui/calendar.tsx',loginManagement='src/components/person-login-management.tsx',orgPicker='src/components/organization-tree-picker.tsx',shell='src/authenticated.tsx'
for(const key of [...routes,calendar,loginManagement,orgPicker,shell])assert.ok(manifest[key]?.isDynamicEntry,'Missing dynamic entry: '+key)
const entry=Object.values(manifest).find(c=>c.isEntry)
assert.ok(entry)
const initial=closure(entry.file),shellFiles=closure(manifest[shell].file)
for(const key of [...routes,calendar,loginManagement,orgPicker,shell])assert.ok(!initial.has(manifest[key].file),'Eager startup import: '+key)
for(const key of [...routes,calendar,loginManagement,orgPicker])assert.ok(!shellFiles.has(manifest[key].file),'Eager shell import: '+key)
for(const key of routes){
 const files=closure(manifest[key].file)
 for(const other of routes.filter(r=>r!==key))assert.ok(!files.has(manifest[other].file),key+' eagerly imports '+other)
 for(const optional of [calendar,loginManagement,orgPicker])assert.ok(!files.has(manifest[optional].file),key+' eagerly imports '+optional)
}
// Virtualization is a feature dependency, never part of the startup/shared shell.
const virtualChunks=report.chunks.filter(c=>c.modules.some(m=>['@tanstack/react-virtual','@tanstack/virtual-core'].includes(m.package)))
assert.ok(virtualChunks.length>0,'Missing FileTree virtualization runtime')
const organizationFiles=closure(manifest['src/pages/organization.tsx'].file)
for(const c of virtualChunks){
 assert.ok(organizationFiles.has(c.file),'Virtual tree dependency missing from organization route')
 assert.ok(closure(manifest[orgPicker].file).has(c.file),'Virtual tree dependency missing from organization picker')
 assert.ok(!initial.has(c.file)&&!shellFiles.has(c.file),'Eager virtual tree runtime')
 for(const key of routes.filter(r=>r!=='src/pages/organization.tsx'))assert.ok(!closure(manifest[key].file).has(c.file),'Unrelated route loads virtual tree: '+key)
}
const initialBytes=[...initial].reduce((n,file)=>n+sizes.get(file).bytes,0)
const initialGzip=[...initial].reduce((n,file)=>n+sizes.get(file).gzip,0)
const total=[...sizes.values()].reduce((n,s)=>n+s.bytes,0)
const max=Math.max(...[...sizes.values()].map(s=>s.bytes))
// Explicit performance budgets; do not increase the bundler warning threshold.
assert.ok(max<=500000,'JS chunk exceeds 500 kB: '+max)
assert.ok(initialBytes<=425000,'Startup JS exceeds 425 kB: '+initialBytes)
assert.ok(initialGzip<=140000,'Startup gzip exceeds 140 kB: '+initialGzip)
console.log(JSON.stringify({chunks:chunks.size,maxBytes:max,initialBytes,initialGzip,totalBytes:total},null,2))
console.log('PASS: eight independent routes, lazy shell/calendar/login management, JS budgets')
