import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

// scrypt is Node's built-in password hashing: slow on purpose, so stolen hashes are hard to crack.
const scryptAsync = promisify(scrypt) as (
  password: string,
  salt: string,
  keylen: number,
) => Promise<Buffer>;

/** Returns "salt:hash" (both hex) ready to store in the database. */
export async function hashPassword(password: string) {
  const salt = randomBytes(16).toString('hex');
  const hash = await scryptAsync(password, salt, 64);
  return `${salt}:${hash.toString('hex')}`;
}

// Checked when the email doesn't exist, so a wrong email takes as long as a wrong password
// (otherwise the response time tells attackers which emails are registered).
const DUMMY_HASH = await hashPassword('not-a-real-password');

export async function verifyPassword(
  password: string,
  stored: string | undefined,
) {
  const [salt, hash] = (stored ?? DUMMY_HASH).split(':');
  const candidate = await scryptAsync(password, salt, 64);
  return (
    timingSafeEqual(candidate, Buffer.from(hash, 'hex')) && stored !== undefined
  );
}
