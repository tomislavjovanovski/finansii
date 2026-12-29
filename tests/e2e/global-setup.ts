import { execFileSync } from 'node:child_process';

/** Resets the dedicated test database before the suite (refuses non-`_test` databases). */
export default function globalSetup(): void {
  execFileSync('npm', ['run', 'db:e2e-reset', '-w', 'backend'], {
    stdio: 'inherit',
    env: process.env,
  });
}
