// Loads api/.env into process.env. main.ts imports this file FIRST,
// so every other file already sees the values when it runs.
import { existsSync } from 'node:fs';

if (existsSync('.env')) process.loadEnvFile('.env');

for (const name of ['DATABASE_URL', 'JWT_SECRET', 'REDIS_HOST', 'SMTP_HOST']) {
  if (!process.env[name])
    throw new Error(`Missing env variable ${name} (copy .env.example to .env)`);
}

// HS256 tokens are only safe with a key of at least 32 bytes.
if (Buffer.byteLength(process.env.JWT_SECRET!) < 32) {
  throw new Error('JWT_SECRET must be at least 32 bytes long');
}
