import { randomBytes, scryptSync, timingSafeEqual, randomUUID } from 'node:crypto';

const KEYLEN = 64;

export function hashPassword(password: string): string {
  const salt = randomBytes(16).toString('hex');
  const hash = scryptSync(password, salt, KEYLEN).toString('hex');
  return `scrypt:${salt}:${hash}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const parts = String(stored || '').split(':');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, hash] = parts;
  const candidate = scryptSync(password, salt, KEYLEN);
  const expected = Buffer.from(hash, 'hex');
  if (candidate.length !== expected.length) return false;
  return timingSafeEqual(candidate, expected);
}

export function newToken() {
  return randomBytes(32).toString('hex');
}

export function newId() {
  return randomUUID();
}

/** Hachage léger du jeton d'Apps Script stocké en base (jamais renvoyé au client). */
export function maskToken(token: string | null | undefined) {
  if (!token) return '';
  if (token.length <= 4) return '••••';
  return `••••••${token.slice(-4)}`;
}
