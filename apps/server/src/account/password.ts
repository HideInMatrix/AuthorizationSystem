import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
const options={N:32768,r:8,p:3,maxmem:64*1024*1024}
function derive(password:string,salt:Buffer):Promise<Buffer>{
  return new Promise((resolve,reject)=>scrypt(password,salt,32,options,(error,key)=>error?reject(error):resolve(key)))
}
export function validatePassword(password:string) {
  if(typeof password!=='string'||password.length<12||Buffer.byteLength(password)>512) throw new Error('INVALID_PASSWORD')
}
export async function hashPassword(password:string) {
  validatePassword(password)
  const salt=randomBytes(16)
  return 'scrypt-v1:'+salt.toString('hex')+':'+(await derive(password,salt)).toString('hex')
}
export async function verifyPassword(password:string,encoded:string|null) {
  if(typeof password!=='string'||Buffer.byteLength(password)>512) return false
  const match=encoded?.match(/^scrypt-v1:([0-9a-f]{32}):([0-9a-f]{64})$/)
  const hash=await derive(password,match?Buffer.from(match[1],'hex'):Buffer.alloc(16))
  return !!match&&timingSafeEqual(hash,Buffer.from(match[2],'hex'))
}

// A shared initial password is not an independent proof of identity. Mark it
// separately so it can only be replaced after verified account ownership.
const INITIAL_PREFIX='initial:'
export const isInitialPassword=(encoded:string|null)=>!!encoded?.startsWith(INITIAL_PREFIX)
export const hashInitialPassword=async(password:string)=>INITIAL_PREFIX+await hashPassword(password)
export function verifyInitialPassword(password:string,encoded:string|null){
  return verifyPassword(password,isInitialPassword(encoded)?encoded!.slice(INITIAL_PREFIX.length):null)
}
