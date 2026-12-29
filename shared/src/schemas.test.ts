import { describe, expect, it } from 'vitest';
import {
  createAccountSchema,
  decimalAmountSchema,
  fractionDigits,
  inviteMemberSchema,
  loginSchema,
  registerSchema,
} from './index';

const bankId = '2f9c0f0e-3f0e-4b8e-8f0e-0a1b2c3d4e5f';

describe('decimalAmountSchema', () => {
  it.each(['0', '12', '-5.5', '1250.50', '999999999999999.9999'])('accepts %s', (value) => {
    expect(decimalAmountSchema.safeParse(value).success).toBe(true);
  });

  it.each(['', '1,5', '1e3', '.5', '5.', '1.23456', 'abc', '1234567890123456'])(
    'rejects %s',
    (value) => {
      expect(decimalAmountSchema.safeParse(value).success).toBe(false);
    },
  );

  it('counts fraction digits without floating point', () => {
    expect(fractionDigits('10')).toBe(0);
    expect(fractionDigits('10.25')).toBe(2);
  });
});

describe('createAccountSchema', () => {
  const base = { name: 'Main', type: 'CHECKING', bankId, currency: 'MKD' };

  it('applies defaults', () => {
    const parsed = createAccountSchema.parse(base);
    expect(parsed.openingBalance).toBe('0');
    expect(parsed.visibility).toBe('SHARED');
  });

  it('rejects more decimals than the currency allows', () => {
    const result = createAccountSchema.safeParse({ ...base, openingBalance: '10.123' });
    expect(result.success).toBe(false);
  });

  it('rejects unknown keys and unsupported currencies', () => {
    expect(createAccountSchema.safeParse({ ...base, householdId: bankId }).success).toBe(false);
    expect(createAccountSchema.safeParse({ ...base, currency: 'XYZ' }).success).toBe(false);
  });

  it('normalizes ibanLast4', () => {
    expect(createAccountSchema.parse({ ...base, ibanLast4: 'ab12' }).ibanLast4).toBe('AB12');
  });
});

describe('auth schemas', () => {
  it('normalizes email and enforces password length', () => {
    const parsed = registerSchema.parse({
      email: '  Ana@Example.COM ',
      password: 'a-long-enough-passphrase',
      displayName: 'Ana',
    });
    expect(parsed.email).toBe('ana@example.com');
    expect(
      registerSchema.safeParse({ email: 'a@b.mk', password: 'short', displayName: 'A' }).success,
    ).toBe(false);
  });

  it('does not enforce length rules on login passwords', () => {
    expect(loginSchema.safeParse({ email: 'a@b.mk', password: 'x' }).success).toBe(true);
  });

  it('does not allow inviting an OWNER', () => {
    expect(inviteMemberSchema.safeParse({ email: 'a@b.mk', role: 'OWNER' }).success).toBe(false);
  });
});
