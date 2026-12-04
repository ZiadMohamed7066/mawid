import { INestApplication, StandardSchemaValidationPipe } from '@nestjs/common';
import cookieParser from 'cookie-parser';

// Shared by main.ts and the e2e tests, so tests run the app exactly like production.
export function configureApp(app: INestApplication) {
  app.use(cookieParser()); // fills request.cookies (the login token lives in a cookie)
  app.useGlobalPipes(new StandardSchemaValidationPipe()); // validates every @Body/@Query that has a zod schema
  app.enableShutdownHooks(); // closes DB and Redis connections on Ctrl+C
}
