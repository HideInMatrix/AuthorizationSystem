import { Module } from '@nestjs/common'
import { DatabaseModule } from '#src/prisma/database.module'
import { SnowflakeService } from '#src/common/snowflake.service'
import { AuditService } from '#src/common/audit.service'

@Module({
  imports: [DatabaseModule],
  providers: [SnowflakeService, AuditService],
  exports: [DatabaseModule, SnowflakeService, AuditService],
})
export class FoundationModule {}
