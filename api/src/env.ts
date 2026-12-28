// Loads api/.env into process.env. main.ts imports this file FIRST,
// so every other file already sees the values when it runs.
import { existsSync } from 'node:fs';

if (existsSync('.env')) process.loadEnvFile('.env');

const required = [
  'DATABASE_URL',
  'JWT_SECRET',
  'MANAGE_SECRET',
  'REDIS_HOST',
  'SMTP_HOST',
];
for (const name of required) {
  if (!process.env[name])
    throw new Error(`Missing env variable ${name} (copy .env.example to .env)`);
}

// HS256 tokens are only safe with a key of at least 32 bytes.
// HMAC keys too (MANAGE_SECRET signs the patients' manage links). Two different keys, so one can rotate alone.
for (const name of ['JWT_SECRET', 'MANAGE_SECRET']) {
  if (Buffer.byteLength(process.env[name]!) < 32)
    throw new Error(`${name} must be at least 32 bytes long`);
}
if (process.env.JWT_SECRET === process.env.MANAGE_SECRET)
  throw new Error('MANAGE_SECRET must differ from JWT_SECRET');
