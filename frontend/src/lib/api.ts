import type { ProblemDetails } from '@finansii/shared';
import { translate, translateServerText } from '@/i18n/core';

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly fieldErrors: { path: string; message: string }[] = [],
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

/**
 * The CSRF token lives in memory only (never localStorage/sessionStorage) and is re-fetched
 * from `/auth/me` after a page reload. The session itself is an HttpOnly cookie the script cannot read.
 */
let csrfToken = '';
export function setCsrfToken(token: string): void {
  csrfToken = token;
}

const BASE = '/api/v1';

export async function api<T>(
  path: string,
  options: { method?: string; body?: unknown; file?: Blob } = {},
): Promise<T> {
  const method = options.method ?? 'GET';
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (options.file) headers['Content-Type'] = 'application/octet-stream';
  else if (options.body !== undefined) headers['Content-Type'] = 'application/json';
  if (method !== 'GET' && csrfToken) headers['X-CSRF-Token'] = csrfToken;

  let response: Response;
  try {
    response = await fetch(`${BASE}${path}`, {
      method,
      headers,
      credentials: 'same-origin',
      // A file is sent as the raw request body (the server reads it as an octet-stream).
      ...(options.file
        ? { body: options.file }
        : options.body !== undefined
          ? { body: JSON.stringify(options.body) }
          : {}),
    });
  } catch {
    throw new ApiError(0, 'NETWORK_ERROR', translate('common.error.network'));
  }

  if (response.status === 204) return undefined as T;

  const text = await response.text();
  let payload: unknown = undefined;
  if (text) {
    try {
      payload = JSON.parse(text);
    } catch {
      payload = undefined;
    }
  }

  if (!response.ok) {
    const problem = payload as Partial<ProblemDetails> | undefined;
    throw new ApiError(
      response.status,
      problem?.code ?? 'UNKNOWN_ERROR',
      translateServerText(problem?.detail ?? problem?.title ?? translate('common.error.generic')),
      (problem?.errors ?? []).map((e) => ({ ...e, message: translateServerText(e.message) })),
    );
  }
  return payload as T;
}
