import { normalizeText } from '../../../shared/text';
import { daysBetween } from '../../imports/domain/date';

export interface TransferCandidate {
  id: string;
  accountId: string;
  /** Signed amount in minor units. */
  amountMinor: bigint;
  currency: string;
  /** ISO date YYYY-MM-DD */
  transactionDate: string;
  description: string;
}

export interface DetectedTransfer {
  fromId: string;
  toId: string;
  score: number;
  reason: string;
  /** Unambiguous and strong enough to be confirmed without a human. Everything else is only suggested. */
  auto: boolean;
}

export interface DetectionOutcome {
  transfers: DetectedTransfer[];
  /** Outflows that matched more than one counterpart (or vice versa); left for manual linking. */
  ambiguous: number;
}

export const MAX_DAY_GAP = 3;
export const SUGGEST_SCORE = 50;
export const AUTO_CONFIRM_SCORE = 90;

// Generic, bank-independent hints only (folded text). Never guessed from a specific bank's format.
const TRANSFER_HINTS = [
  'transfer',
  'prenos',
  'internal',
  'interen',
  'own account',
  'vlasna smetka',
  'sopstvena smetka',
];

function hasHint(description: string): boolean {
  const text = normalizeText(description);
  return TRANSFER_HINTS.some((hint) => text.includes(hint));
}

/**
 * Finds likely transfers between the household's own accounts: an outflow and an inflow of exactly the
 * same amount and currency, in different accounts, a few days apart. Only pairs where each side has a
 * single possible counterpart are reported (ambiguous ones are counted, never guessed).
 *
 * Score: 50 base (amount, currency, accounts, window) + 20 same day / 10 one day apart + 25 when either
 * description carries a generic transfer hint. Pairs scoring >= 90 are confirmed automatically; the rest
 * are suggestions for manual review. Pure and deterministic.
 */
export function detectTransfers(candidates: readonly TransferCandidate[]): DetectionOutcome {
  const outflows = candidates.filter((c) => c.amountMinor < 0n);
  const inflows = candidates.filter((c) => c.amountMinor > 0n);

  const forOut = new Map<string, TransferCandidate[]>();
  const forIn = new Map<string, TransferCandidate[]>();
  for (const out of outflows) {
    const matches = inflows.filter(
      (inc) =>
        inc.amountMinor === -out.amountMinor &&
        inc.currency === out.currency &&
        inc.accountId !== out.accountId &&
        Math.abs(daysBetween(out.transactionDate, inc.transactionDate)) <= MAX_DAY_GAP,
    );
    forOut.set(out.id, matches);
    for (const inc of matches) forIn.set(inc.id, [...(forIn.get(inc.id) ?? []), out]);
  }

  const transfers: DetectedTransfer[] = [];
  let ambiguous = 0;
  for (const out of [...outflows].sort((a, b) => a.id.localeCompare(b.id))) {
    const matches = forOut.get(out.id) ?? [];
    if (matches.length === 0) continue;
    const [only] = matches;
    if (matches.length > 1 || !only || (forIn.get(only.id)?.length ?? 0) > 1) {
      ambiguous += 1;
      continue;
    }
    const gap = Math.abs(daysBetween(out.transactionDate, only.transactionDate));
    const hint = hasHint(out.description) || hasHint(only.description);
    const score = 50 + (gap === 0 ? 20 : gap === 1 ? 10 : 0) + (hint ? 25 : 0);
    const parts = ['same amount and currency', gap === 0 ? 'same day' : `${gap} day(s) apart`];
    if (hint) parts.push('transfer wording');
    transfers.push({
      fromId: out.id,
      toId: only.id,
      score,
      reason: parts.join(', '),
      auto: score >= AUTO_CONFIRM_SCORE,
    });
  }
  return { transfers, ambiguous };
}
