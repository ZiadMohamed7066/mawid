import './env.js'; // must stay the first import
import { ConsoleLogger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';
import { configureApp } from './app.setup.js';

async function bootstrap() {
  const production = process.env.NODE_ENV === 'production';
  const app = await NestFactory.create(AppModule, {
    // One JSON object per line in production (the platform collects stdout); readable text locally.
    logger: new ConsoleLogger({
      json: production,
      logLevels: production
        ? ['log', 'warn', 'error', 'fatal']
        : ['log', 'warn', 'error', 'fatal', 'debug'],
      redact: ['password', 'passwordHash', 'authorization', 'cookie'],
    }),
  });
  configureApp(app);
  const server = app.getHttpServer();
  server.keepAliveTimeout = 65_000; // longer than the proxy's idle timeout, or it gets a reset now and then
  server.headersTimeout = 66_000; // must stay above keepAliveTimeout
  await app.listen(process.env.PORT ?? 3001, '0.0.0.0');
}
await bootstrap();
