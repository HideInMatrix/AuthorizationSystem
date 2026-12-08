import type {Transaction} from '#src/common/audit.service'
import type {Database} from '#src/prisma/database'
import {permitsChannel,channelPolicyProfile,centerInteractiveChannel} from '#src/access/channel-policy'
import {authenticationRegistry} from '#src/authentication/registry'
import {AccessError} from '#src/common/errors'
import {digest} from '#src/oidc/secrets'

/** Reserved positive BIGINT outside the generated Snowflake ID range.
 * The database ID is configuration-only; the public OIDC client remains authsys-admin. */
export const CENTER_APP_ID=1n
export const CENTER_CLIENT_ID='authsys-admin'
export const CENTER_APP_NAME='统一认证中心'
export async function createCenterApplication(tx:Transaction){
 const now=new Date()
 await tx.orm.public.Application.create({id:CENTER_APP_ID,name:CENTER_APP_NAME,url:null,status:'active',registrationPolicy:'closed',accessPolicy:'authenticated',authConfig:{returnIdentities:false,channelPolicy:channelPolicyProfile(true).defaultPolicy},createdAt:now,updatedAt:now})
 // Fresh installation defaults; all later registrations obey these actual grants.
 for(const field of await tx.orm.public.PersonField.all())if(['name','email'].includes(field.code))await tx.orm.public.ApplicationFieldGrant.create({appId:CENTER_APP_ID,fieldId:field.id,canRead:true,canWrite:true,createdAt:now,updatedAt:now})
}
export async function centerProviderBinding(db:Database|Transaction,id:bigint,channel?:string){
 const app=await db.orm.public.Application.where({id:CENTER_APP_ID}).first()
 const link=await db.orm.public.ApplicationAuthProvider.where({appId:CENTER_APP_ID,providerId:id}).first()
 const provider=await db.orm.public.AuthProvider.where({id}).first()
 const selectedChannel=channel??provider?.kind??''
 if(!app||!link||!provider?.enabled||!centerInteractiveChannel(selectedChannel)||authenticationRegistry.channel(selectedChannel)?.providerKind!==provider.kind||!await permitsChannel(db,app,selectedChannel,'login'))throw new AccessError('EXTERNAL_PROVIDER_UNAVAILABLE')
 const stamp=digest('center:'+selectedChannel+':'+provider.id+':'+link.createdAt.toISOString()+':'+provider.updatedAt.toISOString()+':'+app.updatedAt.toISOString()+':'+provider.secretCipher)
 return {provider,stamp}
}
