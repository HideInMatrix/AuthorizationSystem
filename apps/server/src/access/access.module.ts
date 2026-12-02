import { Module } from '@nestjs/common'
import { FoundationModule } from '../common/foundation.module.js'
import { AccessService } from './access.service.js'
@Module({imports:[FoundationModule],providers:[AccessService],exports:[AccessService]})
export class AccessModule {}
