import { Module } from '@nestjs/common'
import { FoundationModule } from '#src/common/foundation.module'
import { OrganizationService } from '#src/organization/organization.service'

@Module({ imports: [FoundationModule], providers: [OrganizationService], exports: [OrganizationService] })
export class OrganizationModule {}
