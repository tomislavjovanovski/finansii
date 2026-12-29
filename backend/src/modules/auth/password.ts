import { argon2id, hash, verify } from 'argon2';

// OWASP-recommended minimum for argon2id: 19 MiB, 2 iterations, 1 lane.
const ARGON_OPTIONS = {
  type: argon2id,
  memoryCost: 19_456,
  timeCost: 2,
  parallelism: 1,
} as const;

export function hashPassword(password: string): Promise<string> {
  return hash(password, ARGON_OPTIONS);
}

export async function verifyPassword(passwordHash: string, password: string): Promise<boolean> {
  try {
    return await verify(passwordHash, password);
  } catch {
    return false;
  }
}

let dummyHash: Promise<string> | undefined;

/** Verifies against a throwaway hash so unknown accounts cost the same time as wrong passwords. */
export async function burnVerification(password: string): Promise<void> {
  dummyHash ??= hashPassword('finansii-timing-equalizer');
  await verifyPassword(await dummyHash, password);
}

// Small local deny-list; a full breached-password check is tracked for a later phase.
const COMMON_PASSWORDS = new Set([
  'password1234',
  'password12345',
  '123456789012',
  '1234567890123',
  'qwertyuiop12',
  'qwerty123456',
  'letmein12345',
  'iloveyou1234',
  'administrator',
  'welcome12345',
  'finansii12345',
  'changeme12345',
  'passwordpassword',
  'abcdefghijkl',
]);

export function passwordPolicyViolation(
  password: string,
  context: { email: string; displayName?: string },
): string | null {
  const lowered = password.toLowerCase();
  if (COMMON_PASSWORDS.has(lowered)) return 'This password is too common.';
  if (/^(.)\1+$/.test(password)) return 'Password must not be a single repeated character.';
  const local = context.email.split('@')[0]?.toLowerCase();
  if (
    lowered === context.email.toLowerCase() ||
    (local && local.length >= 6 && lowered === local)
  ) {
    return 'Password must not be the same as your email.';
  }
  return null;
}
