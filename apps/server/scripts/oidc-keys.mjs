import {readFileSync,appendFileSync,existsSync,writeFileSync,chmodSync} from 'node:fs'
import {generateKeyPairSync,randomBytes} from 'node:crypto'
import {fileURLToPath} from 'node:url'
const path=fileURLToPath(new URL('../../../.env',import.meta.url))
if(!existsSync(path)){
  const password=randomBytes(24).toString('hex')
  writeFileSync(path, '# PostgreSQL 数据库连接地址（包含用户名、密码、主机、端口及数据库名）\nDATABASE_URL=postgresql://authsys:'+password+'@127.0.0.1:15432/authsys\n\n# Redis 连接地址，用于会话相关临时状态及请求限流\nREDIS_URL=redis://127.0.0.1:16379\n\n# 雪花 ID 工作节点编号（0–1023）\nSNOWFLAKE_WORKER_ID=0\n',{mode:0o600,flag:'wx'})
}
chmodSync(path,0o600)
const source=readFileSync(path,'utf8')
const names=new Set(source.split(/\r?\n/).map(line=>line.split('=')[0].trim()))
const entries=[]
const comments={
  "PERSON_UNIQUE_KEY": "人员唯一字段索引的 HMAC 密钥（64 位十六进制字符，须持久保存）",
  "PERSON_DATA_KEY": "人员敏感资料加密密钥（64 位十六进制字符，须持久保存）",
  "OIDC_STORAGE_KEY": "OIDC 协议数据及第三方平台凭证加密密钥（64 位十六进制字符，须持久保存）",
  "OIDC_COOKIE_KEY": "OIDC 会话 Cookie 签名密钥（64 位十六进制字符，须持久保存）",
  "OIDC_SIGNING_JWK": "OIDC ID Token 签名私钥（Base64URL 编码的 JWK，须持久保存）",
  "OIDC_ISSUER": "OIDC 签发者地址（生产环境使用 HTTPS，路径为 /oidc）",
  "ADMIN_WEB_URL": "管理后台访问地址（生产环境使用实际 HTTPS 域名）"
}
const add=(name,value)=>entries.push('# '+comments[name]+'\n'+name+'='+value)
for(const name of ['PERSON_UNIQUE_KEY','PERSON_DATA_KEY','OIDC_STORAGE_KEY','OIDC_COOKIE_KEY'])if(!names.has(name))add(name,randomBytes(32).toString('hex'))
if(!names.has('OIDC_SIGNING_JWK')){
  const {privateKey}=generateKeyPairSync('rsa',{modulusLength:2048})
  const jwk={...privateKey.export({format:'jwk'}),kid:randomBytes(12).toString('hex'),use:'sig',alg:'RS256'}
  add('OIDC_SIGNING_JWK',Buffer.from(JSON.stringify(jwk)).toString('base64url'))
}
if(!names.has('OIDC_ISSUER'))add('OIDC_ISSUER','http://127.0.0.1:3100/oidc')
if(!names.has('ADMIN_WEB_URL'))add('ADMIN_WEB_URL','http://127.0.0.1:5173')
if(entries.length)appendFileSync(path,'\n'+entries.join('\n\n')+'\n',{mode:0o600})
console.log('OIDC local configuration ready (values not displayed)')
