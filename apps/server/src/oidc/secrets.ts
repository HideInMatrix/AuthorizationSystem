import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto'
export const digest=(value:string)=>createHash('sha256').update(value).digest('hex')
export const portalProviderStamp=(row:{id:bigint;updatedAt:Date;secretCipher:string})=>digest('portal:'+row.id+':'+row.updatedAt.toISOString()+':'+row.secretCipher)
const keyId=(key:Buffer)=>createHash('sha256').update(key).digest('hex').slice(0,32)
export class ProtocolSecrets {
  private readonly key:Buffer
  private readonly keys=new Map<string,Buffer>()
  readonly activeId:string
  constructor(secret=process.env.OIDC_STORAGE_KEY,previous=process.env.OIDC_STORAGE_PREVIOUS_KEYS??''){
    if(!secret||!/^[a-fA-F0-9]{64}$/.test(secret))throw new Error('OIDC_STORAGE_KEY must be a persistent 32-byte hex secret')
    this.key=Buffer.from(secret,'hex');this.activeId=keyId(this.key)
    for(const raw of [secret,...previous.split(',').filter(Boolean)]){
      if(!/^[0-9a-f]{64}$/i.test(raw))throw new Error('Invalid OIDC storage key')
      const key=Buffer.from(raw,'hex');this.keys.set(keyId(key),key)
    }
  }
  seal(value:unknown,context:string){
    const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',this.key,iv)
    cipher.setAAD(Buffer.from('oidc-v1:'+this.activeId+':'+context))
    const data=Buffer.concat([cipher.update(JSON.stringify(value),'utf8'),cipher.final()])
    return ['oidc-v1',this.activeId,...[iv,cipher.getAuthTag(),data].map(v=>v.toString('base64url'))].join('.')
  }
  open<T>(value:string,context:string):T{
    const parts=value.split('.'),legacy=parts.length===3
    if(!legacy&&(parts.length!==5||parts[0]!=='oidc-v1'))throw new Error('PROTOCOL_DATA_INVALID')
    const [iv,tag,data]=(legacy?parts:parts.slice(2)).map(v=>Buffer.from(v,'base64url'))
    if(iv.length!==12||tag.length!==16)throw new Error('PROTOCOL_DATA_INVALID')
    const candidates=legacy?[...this.keys.values()]:[this.keys.get(parts[1])]
    for(const key of candidates){
      if(!key)continue
      try{
        const decipher=createDecipheriv('aes-256-gcm',key,iv)
        decipher.setAAD(Buffer.from(legacy?context:'oidc-v1:'+parts[1]+':'+context));decipher.setAuthTag(tag)
        return JSON.parse(Buffer.concat([decipher.update(data),decipher.final()]).toString('utf8')) as T
      }catch{/* Never return unverified plaintext. */}
    }
    throw new Error('PROTOCOL_DATA_KEY_MISMATCH')
  }
  rotate(value:string,context:string){
    const plain=this.open(value,context)
    return value.startsWith('oidc-v1.'+this.activeId+'.')?value:this.seal(plain,context)
  }
}
