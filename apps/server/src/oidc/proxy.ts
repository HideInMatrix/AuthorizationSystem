import {isIP} from 'node:net'

const normalize=(ip:string)=>ip.startsWith('::ffff:')&&isIP(ip.slice(7))===4?ip.slice(7):ip
/** Trust only explicitly configured immediate TCP peers, never a shared subnet. */
export function trustedProxies(value=process.env.OIDC_TRUST_PROXY??''){
  const peers=new Set<string>()
  for(const entry of value.split(',').map(v=>v.trim()).filter(Boolean)){
    if(entry==='loopback'){peers.add('127.0.0.1');peers.add('::1')}
    else if(isIP(entry))peers.add(normalize(entry))
    else throw new Error('OIDC_TRUST_PROXY must contain loopback or explicit proxy IP addresses')
  }
  return {enabled:peers.size>0,contains:(remote:string|undefined)=>!!remote&&peers.has(normalize(remote))}
}
export function publicOrigins(){
  const issuer=process.env.OIDC_ISSUER,admin=process.env.ADMIN_WEB_URL
  if(!issuer||!admin)throw new Error('OIDC_ISSUER and ADMIN_WEB_URL are required')
  const url=new URL(issuer),adminUrl=new URL(admin)
  const loopback=(host:string)=>['127.0.0.1','localhost','[::1]'].includes(host)
  if(url.pathname!=='/oidc'||url.search||url.hash||url.username||url.password||!(url.protocol==='https:'||url.protocol==='http:'&&loopback(url.hostname)))throw new Error('Invalid OIDC issuer')
  if(adminUrl.username||adminUrl.password||!(adminUrl.protocol==='https:'||adminUrl.protocol==='http:'&&loopback(adminUrl.hostname)))throw new Error('Invalid admin URL')
  if(url.protocol==='https:'&&(!trustedProxies().enabled||adminUrl.protocol!=='https:'))throw new Error('HTTPS issuer requires an explicitly trusted TLS proxy and HTTPS admin origin')
  return {issuer,origin:url.origin,adminOrigin:adminUrl.origin}
}
