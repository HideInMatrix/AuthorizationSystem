import { Module } from '@nestjs/common'
import { FoundationModule } from '#src/common/foundation.module'
import { AccessService } from '#src/access/access.service'
@Module({imports:[FoundationModule],providers:[AccessService],exports:[AccessService]})
export class AccessModule {}
