import 'reflect-metadata'
import {fileURLToPath} from 'node:url'
import {DatabaseService} from '../dist/prisma/database.module.js'
import {initializeSystem} from '../dist/bootstrap.js'
process.loadEnvFile(fileURLToPath(new URL('../../../.env',import.meta.url)))
const {BOOTSTRAP_ROOT_NAME,BOOTSTRAP_ADMIN_USERNAME,BOOTSTRAP_ADMIN_PASSWORD}=process.env
if(!BOOTSTRAP_ROOT_NAME||!BOOTSTRAP_ADMIN_USERNAME||!BOOTSTRAP_ADMIN_PASSWORD){console.error('请显式设置 BOOTSTRAP_ROOT_NAME、BOOTSTRAP_ADMIN_USERNAME、BOOTSTRAP_ADMIN_PASSWORD');process.exit(1)}
const db=new DatabaseService()
try{
  await db.onModuleInit()
  console.log('初始化成功',await initializeSystem(db,{rootName:BOOTSTRAP_ROOT_NAME,username:BOOTSTRAP_ADMIN_USERNAME,password:BOOTSTRAP_ADMIN_PASSWORD}))
}catch(error){console.error('初始化失败:',error instanceof Error?error.message:'UNKNOWN_ERROR');process.exitCode=1}
finally{await db.onModuleDestroy()}
