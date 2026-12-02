import { Module } from '@nestjs/common'
import { FoundationModule } from '../common/foundation.module.js'
import { AccountService } from './account.service.js'
@Module({imports:[FoundationModule],providers:[AccountService],exports:[AccountService]})
export class AccountModule {}
