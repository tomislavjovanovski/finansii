import { Writable } from 'node:stream';
import { pino } from 'pino';
import { describe, expect, it } from 'vitest';
import { csrfTokenFor, hashIp, safeEqual, sha256Hex } from './crypto';
import { REDACT_PATHS } from './logger';

describe('log redaction', () => {
  it('removes credentials and money-related fields from log lines', () => {
    const lines: string[] = [];
    const sink = new Writable({
      write(chunk: Buffer, _encoding, callback) {
        lines.push(chunk.toString());
        callback();
      },
    });
    const logger = pino({ redact: { paths: REDACT_PATHS, censor: '[redacted]' } }, sink);
    logger.info(
      {
        req: { headers: { cookie: 'finansii_sid=secret-session', authorization: 'Bearer abc' } },
        body: { password: 'hunter2hunter2', openingBalance: '1234.50', token: 'tok-123' },
      },
      'request',
    );
    const output = lines.join('');
    expect(output).not.toMatch(/secret-session|Bearer abc|hunter2|1234\.50|tok-123/);
    expect(output).toContain('[redacted]');
  });
});

describe('crypto helpers', () => {
  it('derives a stable per-session CSRF token that differs between sessions and secrets', () => {
    const a = csrfTokenFor('secret-one-secret-one-secret-one-1', 'session-1');
    expect(a).toBe(csrfTokenFor('secret-one-secret-one-secret-one-1', 'session-1'));
    expect(a).not.toBe(csrfTokenFor('secret-one-secret-one-secret-one-1', 'session-2'));
    expect(a).not.toBe(csrfTokenFor('secret-two-secret-two-secret-two-2', 'session-1'));
  });

  it('compares in constant time and handles unequal lengths', () => {
    expect(safeEqual('abc', 'abc')).toBe(true);
    expect(safeEqual('abc', 'abd')).toBe(false);
    expect(safeEqual('abc', 'abcd')).toBe(false);
  });

  it('hashes IPs with a key and never returns the raw address', () => {
    const hashed = hashIp('k'.repeat(32), '203.0.113.7');
    expect(hashed).toMatch(/^[0-9a-f]{64}$/);
    expect(hashed).not.toContain('203');
    expect(hashIp('k'.repeat(32), undefined)).toBeNull();
    expect(sha256Hex('a')).toHaveLength(64);
  });
});
