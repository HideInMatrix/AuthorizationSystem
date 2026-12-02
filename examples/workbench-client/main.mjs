import {createWorkbenchClient} from './server.mjs'
const server=await createWorkbenchClient({
  issuer:process.env.OIDC_ISSUER,
  origin:process.env.APP_ORIGIN,
  basePath:process.env.APP_BASE_PATH??'',
  clientId:process.env.CLIENT_ID,
  clientSecret:process.env.CLIENT_SECRET,
})
server.listen(Number(process.env.PORT??5180),process.env.HOST??'127.0.0.1')
process.on('SIGTERM',()=>server.close())
process.on('SIGINT',()=>server.close())
