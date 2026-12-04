import type Provider from 'oidc-provider'
import type {TokenEndpointGrantContext} from 'oidc-provider'
import {randomBytes} from 'node:crypto'
import type {OidcStorage} from '#src/oidc/storage'
import {OperationSource} from '#src/common/operation-source'
import {parseId} from '#src/common/id'
export async function issueExternalSession(provider:Provider,storage:OidcStorage,ctx:TokenEndpointGrantContext,accountId:string,nonce:string,grantType:string){
    const client=ctx.oidc.client,scope='openid profile'
    const grant=new provider.Grant({clientId:client.clientId,accountId})
    grant.addOIDCScope(scope)
    const grantId=await grant.save()
    // Native session has no browser cookie. It is still a real provider Session so
    // existing session listing, per-device logout, and revocation work uniformly.
    const session=new provider.Session()
    const authTime=Math.floor(Date.now()/1000),sid=randomBytes(24).toString('base64url')
    session.loginAccount({accountId,amr:['federated'],loginTs:authTime})
    session.ensureClientContainer(client.clientId)
    session.grantIdFor(client.clientId,grantId)
    session.sidFor(client.clientId,sid)
    try{
      await session.save(86400)
      const token=new provider.AccessToken({client,accountId,grantId,scope,gty:grantType,sid,sessionUid:session.uid,expiresWithSession:true})
      ctx.oidc.entity('Grant',grant)
      ctx.oidc.entity('AccessToken',token)
      const accessToken=await token.save()
      const idToken=new provider.IdToken({sub:accountId},{ctx})
      idToken.set('sub',accountId);idToken.set('nonce',nonce);idToken.set('auth_time',authTime);idToken.set('amr',['federated']);idToken.set('sid',sid)
      ctx.body={access_token:accessToken,token_type:'Bearer',expires_in:token.expiration,scope,id_token:await idToken.issue({use:'idtoken'})}
    }catch(error){
      await storage.revoke(OperationSource.system(),parseId(accountId),session.uid).catch(()=>{})
      await grant.destroy().catch(()=>{})
      throw error
    }
  }
