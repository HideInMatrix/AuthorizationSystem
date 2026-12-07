import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import UnoCSS from 'unocss/vite'
import { fileURLToPath } from 'node:url'
import { existsSync } from 'node:fs'
import {bundleReport} from './scripts/bundle-report'

function canonicalAdminOrigin(origin:URL):Plugin{
  return {
    name:'authsys-canonical-dev-origin',
    apply:'serve',
    configureServer(server){
      server.middlewares.use((req,res,next)=>{
        // Only normalize local browser navigation. Never rewrite an OIDC
        // callback carrying a code/state across sessionStorage origins.
        if(req.method==='GET'||req.method==='HEAD'){
          const authority=req.headers.host
          if(authority&&authority!==origin.host){
            let incoming:URL
            try{incoming=new URL('http://'+authority)}catch{next();return}
            if(['localhost','127.0.0.1'].includes(incoming.hostname)&&incoming.port===origin.port){
              const path=new URL(req.url??'/',origin)
              if(path.origin!==origin.origin){res.writeHead(400);res.end();return}
              const destination=path.pathname==='/callback'?new URL('/',origin):path
              res.writeHead(302,{Location:destination.href,'Cache-Control':'no-store'})
              res.end();return
            }
          }
        }
        next()
      })
    }
  }
}

export default defineConfig(({command})=>{
  // Vite runs from apps/admin-web; local settings live in the workspace root.
  // Load only for serving, not production builds.
  const envPath=fileURLToPath(new URL('../../.env',import.meta.url))
  if(command==='serve'&&existsSync(envPath))process.loadEnvFile(envPath)
  const issuer=process.env.VITE_OIDC_ISSUER??process.env.OIDC_ISSUER??'http://127.0.0.1:3100/oidc'
  const configured=new URL(process.env.ADMIN_WEB_URL??'http://127.0.0.1:5173')
  const port=Number(process.env.ADMIN_WEB_PORT??(configured.port||5173))
  if(command==='serve'&&(!['localhost','127.0.0.1'].includes(configured.hostname)||configured.protocol!=='http:'||Number(configured.port||80)!==port))
    throw new Error('ADMIN_WEB_URL 必须是与 Vite 端口一致的 HTTP 回环地址。')
  return {
    cacheDir: process.env.ADMIN_VITE_CACHE_DIR ?? 'node_modules/.vite',
    plugins: [react(), UnoCSS(), bundleReport(), ...(command==='serve'?[canonicalAdminOrigin(configured)]:[])],
    define: command==='serve'?{'import.meta.env.VITE_OIDC_ISSUER':JSON.stringify(issuer)}:undefined,
    build: {manifest:true, cssCodeSplit:true, rolldownOptions:{output:{codeSplitting:{groups:[{name:'react-runtime',test:/[\/]node_modules[\/](react|react-dom|scheduler)[\/]/},{name:'oidc-runtime',test:/[\/]node_modules[\/]oidc-client-ts[\/]/}]}}}},
    resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
    server: { host: configured.hostname==='localhost'?'127.0.0.1':configured.hostname, port, strictPort: true, proxy: { '/api': process.env.ADMIN_API_TARGET ?? new URL(issuer).origin } },
  }
})
