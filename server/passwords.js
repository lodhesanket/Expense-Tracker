import { randomBytes, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const scrypt = promisify(scryptCallback);
const HASH_BYTES = 64;

export async function hashPassword(password) {
  const salt = randomBytes(16).toString('hex');
  const hash = await scrypt(password, salt, HASH_BYTES);
  return { salt, hash: Buffer.from(hash).toString('hex') };
}

export async function verifyPassword(password, salt, expectedHash) {
  const candidate = Buffer.from(await scrypt(password, salt, HASH_BYTES));
  const expected = Buffer.from(expectedHash, 'hex');
  return candidate.length === expected.length && timingSafeEqual(candidate, expected);
}

export function createOpaqueToken() {
  return randomBytes(32).toString('base64url');
}
