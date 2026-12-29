import type { ImportRowDecision } from '@finansii/shared';
import { tokenSimilarity } from '../../../shared/text';
import { daysBetween } from './date';
import { computeFingerprint } from './fingerprint';

export interface NormalizedImportTx {
  transactionDate: string;
  bookingDate: string | null;
  /** Whitespace-normalized display description. */
  description: string;
  /** Exactly as it appeared in the file. */
  originalDescription: string;
  /** Canonical decimal string, signed. */
  amount: string;
  amountMinor: bigint;
  currency: string;
  bankReference: string | null;
  externalReference: string | null;
  counterpartyName: string | null;
  /** Category text supplied by the bank; used as a categorization hint, never trusted blindly. */
  bankCategory: string | null;
  status: 'PENDING' | 'COMPLETED';
  balanceAfterMinor: bigint | null;
}

export interface ExistingTx {
  id: string;
  bankReference: string | null;
  fingerprint: string;
  fingerprintSeq: number;
  status: 'PENDING' | 'COMPLETED' | 'CANCELLED';
  amountMinor: bigint;
  currency: string;
  transactionDate: string;
  description: string;
  /** Soft-deleted rows still count: re-importing a transaction the user deleted must not resurrect it silently. */
  deleted: boolean;
}

export interface ExistingIndex {
  byReference: ReadonlyMap<string, ExistingTx>;
  /** Keyed by `${fingerprint}:${seq}`. */
  byFingerprint: ReadonlyMap<string, ExistingTx>;
  /** Same-account transactions near the batch's dates/amounts, for pending-completion and probable-duplicate checks. */
  candidates: readonly ExistingTx[];
}

export type ReviewReason = 'REFERENCE_CONFLICT' | 'POSSIBLE_DUPLICATE' | 'PENDING_COMPLETION';

export interface RowClassification {
  rowIndex: number;
  decision: ImportRowDecision;
  reviewReason: ReviewReason | null;
  matchedTransactionId: string | null;
  fingerprint: string | null;
  fingerprintSeq: number | null;
  /** Why a DUPLICATE was decided, for display. */
  note: 'EXACT_REFERENCE' | 'EXACT_FINGERPRINT' | 'REPEATED_IN_FILE' | 'PREVIOUSLY_DELETED' | null;
}

export const PENDING_WINDOW_DAYS = 5;
export const PENDING_SIMILARITY = 0.5;
export const POSSIBLE_DUPLICATE_SIMILARITY = 0.6;

export function fingerprintKey(fingerprint: string, seq: number): string {
  return `${fingerprint}:${seq}`;
}

export function fingerprintFor(accountId: string, tx: NormalizedImportTx): string {
  return computeFingerprint({
    accountId,
    transactionDate: tx.transactionDate,
    amountMinor: tx.amountMinor,
    currency: tx.currency,
    description: tx.description,
    counterpartyName: tx.counterpartyName,
    balanceAfterMinor: tx.balanceAfterMinor,
  });
}

/**
 * Decides, for every valid row of one upload, whether it is NEW, a certain DUPLICATE, or uncertain and
 * needs a human decision. Pure and deterministic; the database supplies `existing`.
 *
 * Priority (see docs/IMPORT_ENGINE.md):
 *  1. Bank reference (unique per account).
 *  2. (fingerprint, occurrence) for rows without a reference.
 *  3. Conservative near-matches -> NEEDS_REVIEW, never silently dropped:
 *     pending transaction that completed, or same amount+date with a similar description.
 * Identical rows inside one file are legitimate and get increasing occurrence numbers.
 * Rows with different signs never match each other, so refunds and reversals are never duplicates.
 */
export function classifyRows(
  accountId: string,
  rows: readonly { rowIndex: number; tx: NormalizedImportTx | null }[],
  existing: ExistingIndex,
): RowClassification[] {
  const occurrences = new Map<string, number>();
  const referencesInFile = new Set<string>();
  const claimed = new Set<string>(); // existing transactions already matched by an earlier row of this file
  const results: RowClassification[] = [];

  for (const row of rows) {
    const tx = row.tx;
    if (!tx) {
      results.push({
        rowIndex: row.rowIndex,
        decision: 'INVALID',
        reviewReason: null,
        matchedTransactionId: null,
        fingerprint: null,
        fingerprintSeq: null,
        note: null,
      });
      continue;
    }

    const fingerprint = fingerprintFor(accountId, tx);
    const seq = (occurrences.get(fingerprint) ?? 0) + 1;
    occurrences.set(fingerprint, seq);

    const base = { rowIndex: row.rowIndex, fingerprint, fingerprintSeq: seq };
    const done = (
      decision: ImportRowDecision,
      reviewReason: ReviewReason | null,
      matched: ExistingTx | null,
      note: RowClassification['note'] = null,
    ): void => {
      if (matched && decision !== 'NEW') claimed.add(matched.id);
      results.push({
        ...base,
        decision,
        reviewReason,
        matchedTransactionId: matched?.id ?? null,
        note,
      });
    };

    const sameFingerprint = existing.byFingerprint.get(fingerprintKey(fingerprint, seq));

    if (tx.bankReference) {
      if (referencesInFile.has(tx.bankReference)) {
        done('DUPLICATE', null, null, 'REPEATED_IN_FILE');
        continue;
      }
      referencesInFile.add(tx.bankReference);

      const byRef = existing.byReference.get(tx.bankReference);
      if (byRef) {
        const identical =
          byRef.amountMinor === tx.amountMinor &&
          byRef.currency === tx.currency &&
          byRef.transactionDate === tx.transactionDate;
        if (identical)
          done('DUPLICATE', null, byRef, byRef.deleted ? 'PREVIOUSLY_DELETED' : 'EXACT_REFERENCE');
        else done('NEEDS_REVIEW', 'REFERENCE_CONFLICT', byRef);
        continue;
      }
      // A transaction imported earlier from an export that lacked references may now reappear with one.
      if (
        sameFingerprint &&
        sameFingerprint.bankReference === null &&
        !claimed.has(sameFingerprint.id)
      ) {
        done('NEEDS_REVIEW', 'POSSIBLE_DUPLICATE', sameFingerprint);
        continue;
      }
      done('NEW', null, null);
      continue;
    }

    if (sameFingerprint && !claimed.has(sameFingerprint.id)) {
      done(
        'DUPLICATE',
        null,
        sameFingerprint,
        sameFingerprint.deleted ? 'PREVIOUSLY_DELETED' : 'EXACT_FINGERPRINT',
      );
      continue;
    }

    const near = existing.candidates.filter(
      (candidate) =>
        !claimed.has(candidate.id) &&
        candidate.amountMinor === tx.amountMinor &&
        candidate.currency === tx.currency &&
        // Exact (fingerprint, seq) identity is handled above; anything else is only a near-match.
        !(candidate.fingerprint === fingerprint && candidate.fingerprintSeq === seq),
    );

    const pending =
      tx.status === 'COMPLETED'
        ? near.find(
            (candidate) =>
              candidate.status === 'PENDING' &&
              !candidate.deleted &&
              Math.abs(daysBetween(candidate.transactionDate, tx.transactionDate)) <=
                PENDING_WINDOW_DAYS &&
              tokenSimilarity(candidate.description, tx.description) >= PENDING_SIMILARITY,
          )
        : undefined;
    if (pending) {
      done('NEEDS_REVIEW', 'PENDING_COMPLETION', pending);
      continue;
    }

    const probable = near.find(
      (candidate) =>
        !candidate.deleted &&
        candidate.transactionDate === tx.transactionDate &&
        // The same fingerprint with a different occurrence number is a legitimate repeat, not a near-duplicate.
        candidate.fingerprint !== fingerprint &&
        tokenSimilarity(candidate.description, tx.description) >= POSSIBLE_DUPLICATE_SIMILARITY,
    );
    if (probable) {
      done('NEEDS_REVIEW', 'POSSIBLE_DUPLICATE', probable);
      continue;
    }

    done('NEW', null, null);
  }

  return results;
}
