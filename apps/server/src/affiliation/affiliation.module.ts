import { Module } from '@nestjs/common'
import { FoundationModule } from '#src/common/foundation.module'
import { AffiliationService } from '#src/affiliation/affiliation.service'

@Module({imports:[FoundationModule],providers:[AffiliationService],exports:[AffiliationService]})
export class AffiliationModule {}
