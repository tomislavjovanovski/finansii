/** Minimal env loading for CLI scripts (seed) that only need the database URL. */
export function loadConfigForTools(): { databaseUrl: string } {
  const databaseUrl = process.env['DATABASE_URL'];
  if (!databaseUrl) throw new Error('DATABASE_URL is not set');
  return { databaseUrl };
}
