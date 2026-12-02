import { Module } from '@nestjs/common'
import { FoundationModule } from '../common/foundation.module.js'
import { PersonService } from './person.service.js'

@Module({imports:[FoundationModule],providers:[PersonService],exports:[PersonService]})
export class PersonModule {}
