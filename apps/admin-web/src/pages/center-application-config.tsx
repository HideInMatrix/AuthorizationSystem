import type {AppDetail} from '../lib/types'
import {ApplicationAuthenticationCards} from '../components/application-authentication-cards'
import '../components/application-authentication-cards.css'

export function CenterApplicationConfig({app,reload}:{app:AppDetail;reload:()=>void}){
 return <section className="center-config" aria-label="认证中心配置">
  <dl className="center-config-summary" aria-label="应用基本信息">
   <div><dt>Client ID</dt><dd className="mono">{app.oidc?.clientId??'authsys-admin'}</dd></div>
   <div><dt>客户端类型</dt><dd>公开客户端 · OIDC / PKCE</dd></div>
   <div><dt>自主注册</dt><dd>{app.registrationPolicy==='open'&&app.channels.policy.registration.length?'开放':'关闭'}</dd></div>
   <div><dt>回调地址</dt><dd>{app.oidc?.redirectUris.join('、')??'—'}</dd></div>
  </dl>
  <ApplicationAuthenticationCards app={app} reload={reload}/>
  {app.channels.policy.login.includes('wecom_workbench')&&app.channels.available.includes('wecom_workbench')&&<dl className="center-config-summary" aria-label="企业微信工作台入口"><div style={{gridColumn:"1/-1"}}><dt>企业微信工作台入口</dt><dd>{new URL('/?authsys_workbench=1',app.oidc?.redirectUris[0]??window.location.origin).href}</dd></div></dl>}
 </section>
}
