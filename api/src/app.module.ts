import { Module } from '@nestjs/common';
import { BullModule } from '@nestjs/bullmq';
import { AuthModule } from './auth/auth.module.js';
import { ServicesModule } from './services/services.module.js';
import { StaffModule } from './staff/staff.module.js';
import { AppointmentsModule } from './appointments/appointments.module.js';
import { PublicModule } from './public/public.module.js';
import { HealthModule } from './health/health.module.js';
import { DemoModule } from './demo/demo.module.js';
import { RateLimitModule } from './rate-limit.js';

@Module({
  imports: [
    // Redis connection used by every background-job queue.
    BullModule.forRoot({
      connection: {
        host: process.env.REDIS_HOST,
        port: Number(process.env.REDIS_PORT ?? 6379),
      },
    }),
    AuthModule, // first: its guard protects every route below
    RateLimitModule, // after AuthModule, so a signed-in clinic is counted per user
    HealthModule,
    ServicesModule,
    StaffModule,
    AppointmentsModule,
    PublicModule,
    // The public demo (one-click login, nightly reset). Off unless the server is the live demo.
    ...(process.env.DEMO_MODE === 'true' ? [DemoModule] : []),
  ],
})
export class AppModule {}
