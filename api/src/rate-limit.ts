import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { Throttle, ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';

// Requests per minute. THROTTLE_SCALE multiplies every limit (the e2e tests set it high, because
// all their requests come from one address). Counts live in this process's memory: fine for the
// single API process we run; switch to Redis storage before running a second one.
const scale = Number(process.env.THROTTLE_SCALE ?? 1);
const perMinute = (limit: number) => ({
  default: { limit: limit * scale, ttl: 60_000 },
});

/** Signing up and logging in: guessing passwords or creating clinics in bulk. */
export const AuthLimit = () => Throttle(perMinute(10));
/** Booking, cancelling, rescheduling: a public form, so the main spam target. */
export const WriteLimit = () => Throttle(perMinute(20));

// Imported after AuthModule: global guards run in module order, so request.user is set here
// and a signed-in clinic is counted per user, everyone else per address.
@Module({
  imports: [
    ThrottlerModule.forRoot({
      throttlers: [{ ttl: 60_000, limit: 300 * scale }], // everything else
      getTracker: (req) => {
        const { user, ip } = req as Express.Request & { ip?: string };
        return user ? `user:${user.id}` : `ip:${ip}`;
      },
    }),
  ],
  providers: [{ provide: APP_GUARD, useClass: ThrottlerGuard }],
})
export class RateLimitModule {}
