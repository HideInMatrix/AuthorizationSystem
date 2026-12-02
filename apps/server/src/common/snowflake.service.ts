import { Injectable } from '@nestjs/common'
import { DatabaseService } from '../prisma/database.module.js'
import { SnowflakeGenerator } from './snowflake.js'

@Injectable()
export class SnowflakeService {
  private readonly generator: SnowflakeGenerator
  constructor(database: DatabaseService) {
    const worker = process.env.SNOWFLAKE_WORKER_ID
    if (worker === undefined || !/^\d{1,4}$/.test(worker)) throw new Error('SNOWFLAKE_WORKER_ID must be 0-1023')
    this.generator = new SnowflakeGenerator(database.client, Number(worker))
  }
  next(): Promise<bigint> { return this.generator.next() }
}
