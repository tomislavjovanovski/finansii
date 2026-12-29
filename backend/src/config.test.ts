import { describe, expect, it } from 'vitest';
import { loadConfig } from './config';

const valid = {
  DATABASE_URL: 'postgresql://u:p@localhost:5432/db',
  SESSION_SECRET: 'x'.repeat(40),
};

describe('loadConfig', () => {
  it('applies safe defaults', () => {
    const config = loadConfig(valid);
    expect(config.registrationMode).toBe('invite');
    expect(config.cookieSecure).toBe(false);
    expect(config.allowedOrigins).toEqual(['http://localhost:5173']);
    expect(config.sessionIdleDays).toBe(30);
  });

  it('defaults cookies to Secure in production', () => {
    const config = loadConfig({ ...valid, NODE_ENV: 'production', SESSION_SECRET: 'y'.repeat(40) });
    expect(config.cookieSecure).toBe(true);
  });

  it('fails fast and lists every problem without echoing secret values', () => {
    expect(() =>
      loadConfig({ DATABASE_URL: 'mysql://x', SESSION_SECRET: 'short-secret' }),
    ).toThrowError(/DATABASE_URL[\s\S]*SESSION_SECRET/);
    try {
      loadConfig({ DATABASE_URL: 'postgresql://u:p@h/db', SESSION_SECRET: 'short-secret' });
    } catch (error) {
      expect(String(error)).not.toContain('short-secret');
    }
  });

  it('rejects placeholder secrets in production', () => {
    expect(() =>
      loadConfig({
        ...valid,
        NODE_ENV: 'production',
        SESSION_SECRET: 'change-me-change-me-change-me-change-me',
      }),
    ).toThrowError(/placeholder/);
  });

  it('parses and normalizes the origin allow-list', () => {
    const config = loadConfig({ ...valid, CORS_ORIGINS: 'http://a.test/, https://b.test' });
    expect(config.allowedOrigins).toEqual(['http://a.test', 'https://b.test']);
    expect(() => loadConfig({ ...valid, CORS_ORIGINS: 'not a url' })).toThrow();
  });

  it('rejects invalid enum and numeric values', () => {
    expect(() => loadConfig({ ...valid, REGISTRATION_MODE: 'anyone' })).toThrow();
    expect(() => loadConfig({ ...valid, BACKEND_PORT: '99999' })).toThrow();
  });
});
