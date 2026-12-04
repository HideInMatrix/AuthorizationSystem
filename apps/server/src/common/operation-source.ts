import { serializeId } from '#src/common/id'

export type VerifiedPrincipal =
  | { kind: 'application'; appId: bigint }
  | { kind: 'user'; appId: bigint; accountId: bigint }
  | { kind: 'administrator'; accountId: bigint; appId?: bigint }
  | { kind: 'personal'; accountId: bigint }

/** Internal boundary only. Future authentication guards must verify the principal
 * before calling this method. Never construct it from request-body fields.
 */
export class OperationSource {
  readonly appId: bigint | null
  readonly accountId: bigint | null

  private constructor(appId: bigint | null, accountId: bigint | null) {
    if (appId !== null) serializeId(appId)
    if (accountId !== null) serializeId(accountId)
    this.appId = appId
    this.accountId = accountId
    Object.freeze(this)
  }

  static fromVerifiedPrincipal(principal: VerifiedPrincipal): OperationSource {
    switch (principal.kind) {
      case 'application':
        serializeId(principal.appId)
        return new OperationSource(principal.appId, null)
      case 'user':
        serializeId(principal.appId)
        serializeId(principal.accountId)
        return new OperationSource(principal.appId, principal.accountId)
      case 'personal':
        return new OperationSource(null, principal.accountId)
      case 'administrator':
        serializeId(principal.accountId)
        return new OperationSource(principal.appId ?? null, principal.accountId)
      default: throw new Error('Unsupported principal')
    }
  }

  /** Only internal bootstrap / maintenance jobs may use this source. */
  static system(): OperationSource { return new OperationSource(null, null) }

  createdFields(now: Date) {
    return { createdAppId: this.appId, createdBy: this.accountId, updatedAppId: this.appId, updatedBy: this.accountId, createdAt: now, updatedAt: now }
  }

  updatedFields(now: Date) {
    return { updatedAppId: this.appId, updatedBy: this.accountId, updatedAt: now }
  }
}
