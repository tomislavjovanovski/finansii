import { describe, expect, it } from 'vitest';
import { hashPassword, passwordPolicyViolation, verifyPassword } from './password';

describe('password hashing', () => {
  it('uses argon2id with a unique salt and verifies correctly', async () => {
    const first = await hashPassword('a-long-secret-passphrase');
    const second = await hashPassword('a-long-secret-passphrase');
    expect(first).toMatch(/^\$argon2id\$/);
    expect(first).not.toBe(second);
    expect(await verifyPassword(first, 'a-long-secret-passphrase')).toBe(true);
    expect(await verifyPassword(first, 'a-long-secret-passphrasE')).toBe(false);
  });

  it('treats a malformed hash as a failed verification instead of throwing', async () => {
    expect(await verifyPassword('not-a-hash', 'anything')).toBe(false);
  });
});

describe('passwordPolicyViolation', () => {
  const context = { email: 'ana.petrovska@example.com' };

  it('rejects common, repeated and email-derived passwords', () => {
    expect(passwordPolicyViolation('Password12345', context)).toMatch(/common/);
    expect(passwordPolicyViolation('aaaaaaaaaaaaaa', context)).toMatch(/repeated/);
    expect(passwordPolicyViolation('ana.petrovska@example.com', context)).toMatch(/email/);
  });

  it('accepts a long passphrase', () => {
    expect(passwordPolicyViolation('correct horse battery staple', context)).toBeNull();
  });
});
