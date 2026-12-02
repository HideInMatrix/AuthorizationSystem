import { Module } from '@nestjs/common'
import { FoundationModule } from '../common/foundation.module.js'
import { AffiliationService } from './affiliation.service.js'

@Module({imports:[FoundationModule],providers:[AffiliationService],exports:[AffiliationService]})
export class AffiliationModule {}
