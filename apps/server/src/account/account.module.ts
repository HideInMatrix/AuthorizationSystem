import { Module } from '@nestjs/common'
import { FoundationModule } from '#src/common/foundation.module'
import { AccountService } from '#src/account/account.service'
@Module({imports:[FoundationModule],providers:[AccountService],exports:[AccountService]})
export class AccountModule {}
