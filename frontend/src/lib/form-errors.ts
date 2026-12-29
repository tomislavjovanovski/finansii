import type { FieldValues, Path, UseFormSetError } from 'react-hook-form';
import { ApiError } from '@/lib/api';

/**
 * Maps an API problem onto form fields where possible. Returns a message for anything
 * that could not be attached to a field so the form can show it in an alert.
 */
export function applyApiError<T extends FieldValues>(
  error: unknown,
  setError: UseFormSetError<T>,
): string | null {
  if (!(error instanceof ApiError)) return 'Something went wrong. Please try again.';
  let unmatched = error.fieldErrors.length === 0;
  for (const fieldError of error.fieldErrors) {
    if (fieldError.path) {
      setError(fieldError.path as Path<T>, { type: 'server', message: fieldError.message });
    } else {
      unmatched = true;
    }
  }
  return unmatched ? error.message : null;
}
