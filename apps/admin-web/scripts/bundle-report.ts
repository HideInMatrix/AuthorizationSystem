import type {Plugin} from 'vite'
import {gzipSync} from 'node:zlib'
import {Buffer} from 'node:buffer'

function packageName(id:string){
 const match=id.match(/\/node_modules\/((?:@[^/]+\/)?[^/]+)\//g)?.at(-1)
 return match?match.slice('/node_modules/'.length,-1):'application'
}
export function bundleReport():Plugin{
 return {name:'authsys-bundle-report',apply:'build',generateBundle(_options,bundle){
   const chunks=Object.values(bundle).flatMap(chunk=>chunk.type==='chunk'?[{
     file:chunk.fileName,name:chunk.name,entry:chunk.isEntry,dynamicEntry:chunk.isDynamicEntry,
     bytes:Buffer.byteLength(chunk.code),gzipBytes:gzipSync(chunk.code).length,
     imports:chunk.imports,dynamicImports:chunk.dynamicImports,
     modules:Object.entries(chunk.modules).map(([id,m])=>({id:id.includes('/node_modules/')?id.slice(id.lastIndexOf('/node_modules/')+14):id.replace(process.cwd()+'/',''),package:packageName(id),renderedBytes:m.renderedLength}))
   }]:[])
   const totals:Record<string,number>={}
   for(const c of chunks)for(const m of c.modules)totals[m.package]=(totals[m.package]??0)+m.renderedBytes
   this.emitFile({type:'asset',fileName:'.vite/bundle-report.json',source:JSON.stringify({chunks,packages:Object.entries(totals).sort((a,b)=>b[1]-a[1])},null,2)})
 }}
}
