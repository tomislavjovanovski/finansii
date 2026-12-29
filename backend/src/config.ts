import { z } from 'zod';

const booleanString = z.enum(['true', 'false']).transform((value) => value === 'true');

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  BACKEND_PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  DATABASE_URL: z
    .string()
    .regex(/^postgres(ql)?:\/\//, 'DATABASE_URL must be a PostgreSQL connection string'),
  SESSION_SECRET: z.string().min(32, 'SESSION_SECRET must be at least 32 characters'),
  CORS_ORIGINS: z
    .string()
    .default('http://localhost:5173')
    .transform((value) =>
      value
        .split(',')
        .map((origin) => origin.trim().replace(/\/$/, ''))
        .filter(Boolean),
    )
    .pipe(z.array(z.url()).min(1)),
  COOKIE_SECURE: booleanString.optional(),
  TRUST_PROXY: z.coerce.number().int().min(0).max(5).default(0),
  REGISTRATION_MODE: z.enum(['open', 'invite']).default('invite'),
  SESSION_IDLE_DAYS: z.coerce.number().int().min(1).max(365).default(30),
  SESSION_ABSOLUTE_DAYS: z.coerce.number().int().min(1).max(365).default(90),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  RATE_LIMIT_AUTH_MAX: z.coerce.number().int().min(1).default(30),
  RATE_LIMIT_LOGIN_FAILURES_MAX: z.coerce.number().int().min(1).default(5),
  RATE_LIMIT_GENERAL_MAX: z.coerce.number().int().min(1).default(600),
  RATE_LIMIT_UPLOAD_MAX: z.coerce.number().int().min(1).default(60),
  IMPORT_MAX_BYTES: z.coerce
    .number()
    .int()
    .min(1024)
    .max(50 * 1024 * 1024)
    .default(10 * 1024 * 1024),
  IMPORT_MAX_ROWS: z.coerce.number().int().min(10).max(50_000).default(5000),
});

export interface Config {
  nodeEnv: 'development' | 'test' | 'production';
  port: number;
  databaseUrl: string;
  sessionSecret: string;
  allowedOrigins: string[];
  cookieSecure: boolean;
  trustProxy: number;
  registrationMode: 'open' | 'invite';
  sessionIdleDays: number;
  sessionAbsoluteDays: number;
  logLevel: z.infer<typeof envSchema>['LOG_LEVEL'];
  imports: {
    /** Maximum upload size in bytes. */
    maxBytes: number;
    /** Maximum data rows per file. */
    maxRows: number;
  };
  rateLimits: {
    /** Per IP, per 15 minutes, on register/login. */
    authMax: number;
    /** Failed logins per account (email) per 15 minutes. */
    loginFailuresMax: number;
    /** Per IP per minute across the whole API. */
    generalMax: number;
    /** Per IP per 15 minutes on file uploads. */
    uploadMax: number;
  };
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const result = envSchema.safeParse(env);
  if (!result.success) {
    const problems = result.error.issues
      .map((issue) => `  - ${issue.path.join('.') || 'env'}: ${issue.message}`)
      .join('\n');
    throw new Error(`Invalid environment configuration:\n${problems}`);
  }
  const values = result.data;
  const cookieSecure = values.COOKIE_SECURE ?? values.NODE_ENV === 'production';

  if (values.NODE_ENV === 'production' && /change-?me|dev-only/i.test(values.SESSION_SECRET)) {
    throw new Error(
      'Invalid environment configuration:\n  - SESSION_SECRET: placeholder value in production',
    );
  }

  return {
    nodeEnv: values.NODE_ENV,
    port: values.BACKEND_PORT,
    databaseUrl: values.DATABASE_URL,
    sessionSecret: values.SESSION_SECRET,
    allowedOrigins: values.CORS_ORIGINS,
    cookieSecure,
    trustProxy: values.TRUST_PROXY,
    registrationMode: values.REGISTRATION_MODE,
    sessionIdleDays: values.SESSION_IDLE_DAYS,
    sessionAbsoluteDays: values.SESSION_ABSOLUTE_DAYS,
    logLevel: values.LOG_LEVEL,
    imports: { maxBytes: values.IMPORT_MAX_BYTES, maxRows: values.IMPORT_MAX_ROWS },
    rateLimits: {
      authMax: values.RATE_LIMIT_AUTH_MAX,
      loginFailuresMax: values.RATE_LIMIT_LOGIN_FAILURES_MAX,
      generalMax: values.RATE_LIMIT_GENERAL_MAX,
      uploadMax: values.RATE_LIMIT_UPLOAD_MAX,
    },
  };
}
