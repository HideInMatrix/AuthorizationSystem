import { Injectable, Module, type OnModuleInit, type OnModuleDestroy } from '@nestjs/common'
import { createDatabase, type Database } from '#src/prisma/database'

@Injectable()
export class DatabaseService implements OnModuleInit, OnModuleDestroy {
  readonly client: Database

  constructor() {
    this.client = createDatabase(process.env.DATABASE_URL ?? '')
  }

  async onModuleInit() {
    // Execute a real query, not merely create a lazy connection.
    try {
      await this.client.orm.public.SnowflakeState.select('worker').limit(1).all()
    } catch (error) {
      await this.client.close()
      throw error
    }
  }

  async onModuleDestroy() {
    await this.client.close()
  }
}

@Module({ providers: [DatabaseService], exports: [DatabaseService] })
export class DatabaseModule {}
