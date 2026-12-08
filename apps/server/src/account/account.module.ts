import { Module } from '@nestjs/common'
import { FoundationModule } from '#src/common/foundation.module'
import {PersonModule} from '#src/person/person.module'
import { AccountService } from '#src/account/account.service'
@Module({imports:[FoundationModule,PersonModule],providers:[AccountService],exports:[AccountService]})
export class AccountModule {}
