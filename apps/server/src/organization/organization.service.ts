import { Injectable } from '@nestjs/common'
import { DatabaseService } from '../prisma/database.module.js'
import { AuditService, type Transaction } from '../common/audit.service.js'
import { SnowflakeService } from '../common/snowflake.service.js'
import type { OperationSource } from '../common/operation-source.js'
import { serializeId } from '../common/id.js'

export type OrganizationErrorCode =
  | 'INVALID_NAME' | 'NOT_FOUND' | 'ROOT_EXISTS' | 'ROOT_REQUIRED'
  | 'ROOT_PROTECTED' | 'ORGANIZATION_CYCLE' | 'REFERENCE_CONFLICT'
  | 'IDENTITY_MEMBERSHIP_UNCONFIRMED' | 'TREE_INCONSISTENT'

export class OrganizationError extends Error {
  constructor(readonly code: OrganizationErrorCode) {
    super(code)
    this.name = 'OrganizationError'
  }
}

type OrganizationRow = {
  id: bigint
  parentId: bigint | null
  name: string
  createdAt: Date
  updatedAt: Date
}

export type OrganizationDto = {
  id: string
  parentId: string | null
  name: string
  createdAt: string
  updatedAt: string
}

function dto(row: OrganizationRow): OrganizationDto {
  return { id: serializeId(row.id), parentId: row.parentId === null ? null : serializeId(row.parentId),
    name: row.name, createdAt: row.createdAt.toISOString(), updatedAt: row.updatedAt.toISOString() }
}

function nameOf(input: string): string {
  if (typeof input !== 'string') throw new OrganizationError('INVALID_NAME')
  const name = input.trim()
  if (!name || name.length > 200 || name.includes('\u0000')) throw new OrganizationError('INVALID_NAME')
  return name
}

/** Transaction-scoped, shared by all organization topology and membership mutations.
 * Reserve this two-int key for this module. Never acquire it after taking entity row locks.
 */
async function lockTree(tx: Transaction): Promise<void> {
  await tx.query(tx.raw.sql`SELECT 1 AS locked FROM pg_advisory_xact_lock(81012, 1)`
    .returnsRow({ locked: 'pg/int4@1' }).build())
}

async function findNode(tx: Transaction, id: bigint) {
  serializeId(id)
  const row = await tx.orm.public.Organization.where({ id }).first()
  if (!row) throw new OrganizationError('NOT_FOUND')
  return row
}

async function requirePerson(tx: Transaction, id: bigint) {
  serializeId(id)
  const row = await tx.orm.public.Person.where({ id }).select('id').first()
  if (!row) throw new OrganizationError('NOT_FOUND')
}

/** Internal service. Transport-level authorization is deliberately not exposed yet.
 * Callers must enforce operation permission and the applicable scope before use.
 */
@Injectable()
export class OrganizationService {
  constructor(private readonly database: DatabaseService, private readonly ids: SnowflakeService,
    private readonly audit: AuditService) {}

  async initializeRoot(source: OperationSource, input: string): Promise<OrganizationDto> {
    const name = nameOf(input)
    const id = await this.ids.next()
    return this.audit.mutate(source, { action: 'organization.initialize', resourceType: 'organization', resourceId: id }, async tx => {
      await lockTree(tx)
      const root = await tx.orm.public.Organization.where({ parentId: null }).first()
      if (root) throw new OrganizationError('ROOT_EXISTS')
      const now = new Date()
      const row = await tx.orm.public.Organization.create({ id, parentId: null, name, createdAt: now, updatedAt: now })
      return dto(row)
    })
  }

  async create(source: OperationSource, parentId: bigint, input: string): Promise<OrganizationDto> {
    const name = nameOf(input)
    serializeId(parentId)
    const id = await this.ids.next()
    return this.audit.mutate(source, { action: 'organization.create', resourceType: 'organization', resourceId: id }, async tx => {
      await lockTree(tx)
      await findNode(tx, parentId)
      const now = new Date()
      return dto(await tx.orm.public.Organization.create({ id, parentId, name, createdAt: now, updatedAt: now }))
    })
  }

  async update(source: OperationSource, id: bigint, patch: { name?: string; parentId?: bigint | null }): Promise<OrganizationDto> {
    serializeId(id)
    const name = patch.name === undefined ? undefined : nameOf(patch.name)
    const parentId = patch.parentId
    if (parentId !== undefined && parentId !== null) serializeId(parentId)
    return this.audit.mutate(source, { action: 'organization.update', resourceType: 'organization', resourceId: id }, async tx => {
      await lockTree(tx)
      const node = await findNode(tx, id)
      if (parentId !== undefined && parentId !== node.parentId) {
        if (node.parentId === null || parentId === null) throw new OrganizationError('ROOT_PROTECTED')
        // UNION rather than UNION ALL ensures termination even if legacy data contains a cycle.
        await findNode(tx, parentId)
        const ancestors = await tx.query(tx.raw.sql`
          WITH RECURSIVE chain(id,parent_id) AS (
            SELECT id,parent_id FROM public.organization WHERE id = ${parentId}
            UNION
            SELECT o.id,o.parent_id FROM public.organization o JOIN chain c ON o.id=c.parent_id
          )
          SELECT id::text AS id, COALESCE(parent_id::text, '') AS parent_id FROM chain
        `.returnsRow({ id: 'pg/text@1', parent_id: 'pg/text@1' }).build())
        if (ancestors.some(row => row.id === id.toString())) throw new OrganizationError('ORGANIZATION_CYCLE')
        if (!ancestors.some(row => row.parent_id === '')) throw new OrganizationError('TREE_INCONSISTENT')
      }
      if ((name === undefined || name === node.name) && (parentId === undefined || parentId === node.parentId)) return dto(node)
      await tx.orm.public.Organization.where({ id }).update({
        ...(name === undefined ? {} : { name }), ...(parentId === undefined ? {} : { parentId }), updatedAt: new Date(),
      })
      return dto(await findNode(tx, id))
    })
  }

  /** Only unreferenced non-root leaves can be deleted. No cascading cleanup. */
  async remove(source: OperationSource, id: bigint): Promise<void> {
    serializeId(id)
    await this.audit.mutate(source, { action: 'organization.remove', resourceType: 'organization', resourceId: id }, async tx => {
      await lockTree(tx)
      const node = await tx.orm.public.Organization.where({ id }).forUpdate().first()
      if (!node) throw new OrganizationError('NOT_FOUND')
      if (node.parentId === null) throw new OrganizationError('ROOT_PROTECTED')
      // Target row lock blocks concurrent new FK references until the delete commits.
      if (await tx.orm.public.Organization.where({ parentId: id }).select('id').first()
        || await tx.orm.public.PersonOrganization.where({ organizationId: id }).select('personId').first()
        || await tx.orm.public.PersonIdentity.where({ organizationId: id }).select('personId').first()
        || await tx.orm.public.ApplicationOrgGrant.where({ organizationId: id }).select('appId').first()
        || await tx.orm.public.AdministratorOrg.where({ organizationId: id }).select('accountId').first()) {
        throw new OrganizationError('REFERENCE_CONFLICT')
      }
      await tx.orm.public.Organization.where({ id }).delete()
    })
  }

  /** Flat snapshot: no fixed tree depth and no recursive JS serialization. */
  async list(): Promise<OrganizationDto[]> {
    const rows = await this.database.client.orm.public.Organization.orderBy(row => row.id.asc()).all()
    return rows.map(dto)
  }

  async get(id: bigint): Promise<OrganizationDto> {
    serializeId(id)
    const row = await this.database.client.orm.public.Organization.where({ id }).first()
    if (!row) throw new OrganizationError('NOT_FOUND')
    return dto(row)
  }

  /** Includes the starting node; useful later for grant inheritance and admin scopes. */
  async ancestorIds(id: bigint): Promise<string[]> {
    serializeId(id)
    const rows = await this.database.client.query(this.database.client.raw.sql`
      WITH RECURSIVE chain(id,parent_id) AS (
        SELECT id,parent_id FROM public.organization WHERE id = ${id}
        UNION
        SELECT o.id,o.parent_id FROM public.organization o JOIN chain c ON o.id=c.parent_id
      )
      SELECT id::text AS id, COALESCE(parent_id::text, '') AS parent_id FROM chain
    `.returnsRow({ id: 'pg/text@1', parent_id: 'pg/text@1' }).build())
    if (!rows.length) throw new OrganizationError('NOT_FOUND')
    if (!rows.some(row => row.parent_id === '')) throw new OrganizationError('TREE_INCONSISTENT')
    return rows.map(row => row.id)
  }

  async descendantIds(id: bigint): Promise<string[]> {
    serializeId(id)
    const rows = await this.database.client.query(this.database.client.raw.sql`
      WITH RECURSIVE chain(id) AS (
        SELECT id FROM public.organization WHERE id = ${id}
        UNION
        SELECT o.id FROM public.organization o JOIN chain c ON o.parent_id=c.id
      )
      SELECT id::text AS id FROM chain
    `.returnsRow({ id: 'pg/text@1' }).build())
    if (!rows.length) throw new OrganizationError('NOT_FOUND')
    return rows.map(row => row.id)
  }

  async bind(source: OperationSource, personId: bigint, organizationId: bigint): Promise<void> {
    serializeId(personId)
    serializeId(organizationId)
    await this.audit.mutate(source, { action: 'membership.add', resourceType: 'person', resourceId: personId, relatedResourceId: organizationId }, async tx => {
      await lockTree(tx)
      await requirePerson(tx, personId)
      await findNode(tx, organizationId)
      await tx.execute(tx.raw.sql`
        INSERT INTO public.person_organization (person_id,organization_id,created_at)
        VALUES (${personId},${organizationId},now()) ON CONFLICT (person_id,organization_id) DO NOTHING
      `.affectedCount().build())
    })
  }

  async unbind(source: OperationSource, personId: bigint, organizationId: bigint): Promise<void> {
    serializeId(personId)
    serializeId(organizationId)
    await this.audit.mutate(source, { action: 'membership.remove', resourceType: 'person', resourceId: personId, relatedResourceId: organizationId }, async tx => {
      await lockTree(tx)
      await requirePerson(tx, personId)
      await findNode(tx, organizationId)
      const existing = await tx.orm.public.PersonOrganization.where({ personId, organizationId }).first()
      if (!existing) return
      // The product rule is still unconfirmed. Do not silently remove or retain related identities on unbind.
      if (await tx.orm.public.PersonIdentity.where({ personId, organizationId }).select('personId').first()) {
        throw new OrganizationError('IDENTITY_MEMBERSHIP_UNCONFIRMED')
      }
      await tx.orm.public.PersonOrganization.where({ personId, organizationId }).delete()
    })
  }

  async memberships(personId: bigint): Promise<string[]> {
    serializeId(personId)
    return this.database.client.transaction(async tx => {
      await requirePerson(tx, personId)
      const rows = await tx.orm.public.PersonOrganization.where({ personId }).select('organizationId').all()
      return rows.map(row => serializeId(row.organizationId))
    })
  }
}
