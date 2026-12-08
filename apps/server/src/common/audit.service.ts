import { Injectable, Logger } from '@nestjs/common'
import { DatabaseService } from '#src/prisma/database.module'
import { SnowflakeService } from '#src/common/snowflake.service'
import { OperationSource } from '#src/common/operation-source'
import { serializeId } from '#src/common/id'
import type { Database } from '#src/prisma/database'

export type Transaction = Parameters<Parameters<Database['transaction']>[0]>[0]

export type AuditAction = {
  action: string
  resourceType: string
  resourceId?: bigint
  relatedResourceId?: bigint
  typeId?: bigint
  authorizationSource?: string
  decision?: string
  organizationGrantChanges?: {add:bigint[];remove:bigint[]}
}

function validate(source: OperationSource, event: AuditAction) {
  if (!(source instanceof OperationSource)) throw new Error('Verified operation source required')
  // Codes are internal constants, not arbitrary request text.
  for (const code of [event.action, event.resourceType]) {
    if (!/^[a-z][a-z0-9_.-]{0,79}$/.test(code)) throw new Error('Invalid audit code')
  }
  if (event.resourceId !== undefined) serializeId(event.resourceId)
  if (event.relatedResourceId !== undefined) serializeId(event.relatedResourceId)
  if (event.typeId !== undefined) serializeId(event.typeId)
  if(event.organizationGrantChanges)for(const id of [...event.organizationGrantChanges.add,...event.organizationGrantChanges.remove])serializeId(id)
  for(const code of [event.authorizationSource,event.decision])if(code!==undefined&&!/^[a-z][a-z0-9_:-]{0,79}$/.test(code))throw new Error('Invalid audit detail')
}

function auditDetail(event: AuditAction): Record<string,string|string[]> {
  return { ...(event.relatedResourceId === undefined ? {} : {relatedResourceId:serializeId(event.relatedResourceId)}), ...(event.typeId === undefined ? {} : {typeId:serializeId(event.typeId)}),...(event.authorizationSource?{authorizationSource:event.authorizationSource}:{}),...(event.decision?{decision:event.decision}:{}),...(event.organizationGrantChanges?{requestedAdd:event.organizationGrantChanges.add.map(serializeId),requestedRemove:event.organizationGrantChanges.remove.map(serializeId)}:{}) }
}

@Injectable()
export class AuditService {
  private readonly logger = new Logger(AuditService.name)
  constructor(private readonly database: DatabaseService, private readonly ids: SnowflakeService) {}

  /** Reserve audit ID before opening the business transaction. Successful writes
   * and audit records commit together. Failure records carry no raw error or payload.
   */
  async mutate<T>(source: OperationSource, event: AuditAction, operation: (tx: Transaction) => Promise<T>, resourceIdFromResult?: (result: T) => bigint|null,shouldAudit?: (result:T)=>boolean): Promise<T> {
    validate(source, event)
    const id = await this.ids.next()
    const base = { id, appId: source.appId, actorAccountId: source.accountId,
      action: event.action, resourceType: event.resourceType, resourceId: event.resourceId ?? null }
    let callbackFailed = false
    try {
      return await this.database.client.transaction(async tx => {
        let result: T
        try { result = await operation(tx) } catch (error) {
          callbackFailed = true
          throw error
        }
        const actualId = resourceIdFromResult?.(result) ?? base.resourceId
        if (actualId !== null) serializeId(actualId)
        if(!shouldAudit||shouldAudit(result))await tx.orm.public.AuditLog.create({ ...base, resourceId: actualId, occurredAt: new Date(), result: 'success', detail: auditDetail(event) })
        return result
      })
    } catch (error) {
      // If commit status is uncertain, do not claim the business operation failed.
      if (callbackFailed) {
        try {
          await this.database.client.orm.public.AuditLog.create({ ...base, occurredAt: new Date(), result: 'failure', detail: auditDetail(event) })
        } catch {
          this.logger.error('Failed to persist operation failure audit')
        }
      }
      throw error
    }
  }

  async denied(source: OperationSource, event: AuditAction): Promise<void> {
    validate(source, event)
    await this.database.client.orm.public.AuditLog.create({
      id: await this.ids.next(), appId: source.appId, actorAccountId: source.accountId,
      action: event.action, resourceType: event.resourceType, resourceId: event.resourceId ?? null,
      occurredAt: new Date(), result: 'denied', detail: auditDetail(event),
    })
  }
}
