import { Module } from '@nestjs/common'
import { FoundationModule } from '../common/foundation.module.js'
import { OrganizationService } from './organization.service.js'

@Module({ imports: [FoundationModule], providers: [OrganizationService], exports: [OrganizationService] })
export class OrganizationModule {}
