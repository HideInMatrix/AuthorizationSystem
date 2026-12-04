import { Module } from '@nestjs/common'
import { FoundationModule } from '#src/common/foundation.module'
import { PersonService } from '#src/person/person.service'

@Module({imports:[FoundationModule],providers:[PersonService],exports:[PersonService]})
export class PersonModule {}
