import { INestApplication, StandardSchemaValidationPipe } from '@nestjs/common';
import cookieParser from 'cookie-parser';
import type { Express } from 'express';
import helmet from 'helmet';
import { requestScope } from './prisma/tenant-scope.js';

// Shared by main.ts and the e2e tests, so tests run the app exactly like production.
export function configureApp(app: INestApplication) {
  // Requests reach the API through proxies (Next's /api rewrite, and Caddy in production).
  // Trusting that many hops makes request.ip the real visitor, which rate limiting counts by.
  // The API port itself must never be reachable from the internet, or the header could be faked.
  const hops = Number(process.env.TRUST_PROXY_HOPS ?? 1);
  (app.getHttpAdapter().getInstance() as Express).set('trust proxy', hops);
  app.use(helmet()); // safe default headers (nosniff, frame-ancestors, HSTS, ...)
  app.use(cookieParser()); // fills request.cookies (the login token lives in a cookie)
  // Each request gets its own clinic scope; the auth guard or a public route sets the clinic in it.
  app.use((_req: unknown, _res: unknown, next: () => void) =>
    requestScope(next),
  );
  app.useGlobalPipes(new StandardSchemaValidationPipe()); // validates every @Body/@Query that has a zod schema
  app.enableShutdownHooks(); // closes DB and Redis connections on Ctrl+C / SIGTERM
}
