import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

/** 256-bit opaque token, URL/cookie safe. */
export function generateToken(): string {
  return randomBytes(32).toString('base64url');
}

export function sha256Hex(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

export function hmacHex(secret: string, value: string): string {
  return createHmac('sha256', secret).update(value).digest('hex');
}

export function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

/** One-way keyed hash of a client IP for audit logs, so raw addresses are not stored. */
export function hashIp(secret: string, ip: string | undefined): string | null {
  return ip ? hmacHex(secret, `ip:${ip}`) : null;
}

export function csrfTokenFor(secret: string, sessionId: string): string {
  return hmacHex(secret, `csrf:${sessionId}`);
}
