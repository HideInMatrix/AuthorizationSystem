import { Module } from '@nestjs/common'
import { DatabaseModule } from '../prisma/database.module.js'
import { SnowflakeService } from './snowflake.service.js'
import { AuditService } from './audit.service.js'

@Module({
  imports: [DatabaseModule],
  providers: [SnowflakeService, AuditService],
  exports: [DatabaseModule, SnowflakeService, AuditService],
})
export class FoundationModule {}
