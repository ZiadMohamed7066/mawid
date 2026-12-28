import { InjectQueue, Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger, type OnApplicationBootstrap } from '@nestjs/common';
import type { Queue } from 'bullmq';
import { PrismaService } from '../prisma/prisma.service.js';
import { acrossTenants } from '../prisma/tenant-scope.js';
import { DEMO_CLINICS, resetDemoClinics } from './demo-data.js';

/**
 * Puts the demo clinics back every night at 03:00 (Riyadh), with visits around the new day, so whatever
 * visitors changed is gone and the calendar always shows a working week. Demo mode only.
 */
@Processor('demo')
export class DemoProcessor
  extends WorkerHost
  implements OnApplicationBootstrap
{
  private readonly logger = new Logger(DemoProcessor.name);

  constructor(
    private readonly prisma: PrismaService,
    @InjectQueue('demo') private readonly queue: Queue,
  ) {
    super();
  }

  async onApplicationBootstrap() {
    await this.queue.upsertJobScheduler(
      'nightly-reset',
      { pattern: '0 3 * * *', tz: 'Asia/Riyadh' },
      { name: 'reset', opts: { removeOnComplete: true, removeOnFail: 20 } },
    );
    // A fresh server (or a database restored without them) gets the demo clinics right away.
    const present = await this.prisma.tenant.count({
      where: { slug: { in: DEMO_CLINICS.map((c) => c.slug) } },
    });
    if (present < DEMO_CLINICS.length) await this.reset();
  }

  process() {
    return this.reset();
  }

  /** Works across clinics on purpose: it replaces the demo ones and touches nothing else. */
  private async reset() {
    const counts = await acrossTenants(() => resetDemoClinics(this.prisma));
    this.logger.log('Demo clinics reset', counts);
    return counts;
  }
}
