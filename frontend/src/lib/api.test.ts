import { afterEach, describe, expect, it, vi } from 'vitest';
import { api, ApiError, setCsrfToken } from './api';
import { formatAmount, formatMoney } from './format';
import { mockFetch } from '@/test/utils';

afterEach(() => {
  vi.unstubAllGlobals();
  setCsrfToken('');
});

describe('api client', () => {
  it('sends the CSRF token on state-changing requests only, with same-origin credentials', async () => {
    const { calls } = mockFetch(() => ({ body: { ok: true } }));
    setCsrfToken('tok-123');
    await api('/things');
    await api('/things', { method: 'POST', body: { a: 1 } });

    const get = calls[0]?.init;
    const post = calls[1]?.init;
    expect((get?.headers as Record<string, string>)['X-CSRF-Token']).toBeUndefined();
    expect((post?.headers as Record<string, string>)['X-CSRF-Token']).toBe('tok-123');
    expect(post?.credentials).toBe('same-origin');
    expect(post?.body).toBe('{"a":1}');
    expect(calls[0]?.url).toBe('/api/v1/things');
  });

  it('turns problem+json responses into ApiError with field errors', async () => {
    mockFetch(() => ({
      status: 400,
      body: {
        code: 'VALIDATION_ERROR',
        title: 'Validation failed',
        detail: 'The request contains invalid data.',
        errors: [{ path: 'email', message: 'Enter a valid email address' }],
      },
    }));
    const error = await api('/x').catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({
      status: 400,
      code: 'VALIDATION_ERROR',
      fieldErrors: [{ path: 'email', message: 'Enter a valid email address' }],
    });
  });

  it('returns undefined for 204 and a friendly error for network failures', async () => {
    mockFetch(() => ({ status: 204 }));
    expect(await api('/x', { method: 'POST' })).toBeUndefined();

    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('failed')));
    await expect(api('/x')).rejects.toMatchObject({ code: 'NETWORK_ERROR' });
  });

  it('does not leak raw bodies of unparseable error responses', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(new Response('<html>boom</html>', { status: 502 })),
    );
    const error = (await api('/x').catch((e: unknown) => e)) as ApiError;
    expect(error.message).not.toContain('boom');
    expect(error.status).toBe(502);
  });
});

describe('money formatting', () => {
  it('formats decimal strings without converting them to floats', () => {
    expect(formatAmount('1250.50', 'EUR')).toBe('€1,250.50');
    expect(formatMoney({ amount: '0.30', currency: 'MKD' })).toContain('0.30');
  });

  it('keeps digits that a float cannot represent', () => {
    expect(formatAmount('123456789012345.67', 'EUR')).toBe('€123,456,789,012,345.67');
  });

  it('formats negative amounts', () => {
    expect(formatAmount('-5.00', 'EUR')).toContain('5.00');
  });
});
