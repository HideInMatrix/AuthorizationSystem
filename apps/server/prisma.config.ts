import { definePrismaConfig } from 'prisma/config'
import { defineConfig } from '@prisma/orm-postgres/config'
import { fileURLToPath } from 'node:url'

// Containers receive configuration through their environment, not an embedded .env.
try{process.loadEnvFile(fileURLToPath(new URL('../../.env', import.meta.url)))}catch(error){
  if((error as NodeJS.ErrnoException).code!=='ENOENT')throw error
}
const connection = process.env.DATABASE_URL
if (!connection) throw new Error('DATABASE_URL is required')
export default definePrismaConfig({
  orm: defineConfig({ contract: './src/prisma/contract.prisma', db: { connection } }),
})
