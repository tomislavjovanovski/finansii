import { recognizeNlbTurnover } from './nlb';
import type { GridLayout } from './types';

/**
 * Bank sheets that are not a plain table. Each recogniser returns null unless the sheet is unmistakably
 * its layout, so ordinary files are never reinterpreted.
 */
export function recognizeLayout(grid: readonly string[][]): GridLayout | null {
  return recognizeNlbTurnover(grid);
}
