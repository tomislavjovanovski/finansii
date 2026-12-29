import { createHash } from 'node:crypto';
import { normalizeText } from '../../../shared/text';

export interface FingerprintInput {
  accountId: string;
  /** ISO date YYYY-MM-DD */
  transactionDate: string;
  /** Signed amount in minor units. */
  amountMinor: bigint;
  currency: string;
  description: string;
  counterpartyName?: string | null;
  /** Running balance after the transaction in minor units, when the bank provides it. */
  balanceAfterMinor?: bigint | null;
}

const FIELD_SEPARATOR = '\u241f';

/**
 * Deterministic identity of a transaction when the bank gives no stable reference.
 *
 * Deliberately uses only fields that stay the same when the same transaction appears in different
 * exports: account, transaction date, signed amount, currency, normalized description, counterparty
 * and (when present) the running balance. The booking date is excluded because it may be missing in an
 * early export and present in a later one. The signed amount means a refund or reversal (opposite sign)
 * can never collide with the original. Two genuine identical rows are told apart by an occurrence
 * counter (fingerprintSeq), not by the hash.
 */
export function computeFingerprint(input: FingerprintInput): string {
  const fields = [
    'v1',
    input.accountId,
    input.transactionDate,
    input.amountMinor.toString(),
    input.currency,
    normalizeText(input.description),
    normalizeText(input.counterpartyName ?? ''),
    input.balanceAfterMinor === null || input.balanceAfterMinor === undefined
      ? ''
      : input.balanceAfterMinor.toString(),
  ];
  return createHash('sha256').update(fields.join(FIELD_SEPARATOR)).digest('hex');
}
