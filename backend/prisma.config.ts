import { defineConfig } from 'prisma/config';

try {
  process.loadEnvFile('../.env');
} catch {
  // No .env file: rely on the process environment (CI, Docker).
}

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
    seed: 'tsx prisma/seed.ts',
  },
  datasource: {
    // A placeholder keeps `prisma generate` working without a database.
    url:
      process.env['DATABASE_URL'] ??
      'postgresql://placeholder:placeholder@localhost:5432/placeholder',
  },
});
