import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { tenantIsolation } from './tenant-scope.js';

// The database client. Inject PrismaService anywhere you need to query.
// Every query on a clinic's data is limited to the current request's clinic (see tenant-scope.ts).
@Injectable()
export class PrismaService
  extends PrismaClient
  implements OnModuleInit, OnModuleDestroy
{
  constructor() {
    super();
    // The extension doesn't change any query's types, so the extended client is still a PrismaService.
    return this.$extends(tenantIsolation) as unknown as PrismaService;
  }

  async onModuleInit() {
    await this.$connect();
  }

  async onModuleDestroy() {
    await this.$disconnect();
  }
}
