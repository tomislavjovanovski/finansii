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

// ---- conversions between currencies ---------------------------------------------------------------

/** Words that say "this was a currency exchange" (folded text). Only generic wording, never a bank's format. */
const CONVERSION_HINTS = ['druga valuta', 'konverzij', 'exchange', 'devizn', 'kupoprodaz', 'fx'];

const CONVERSION_WINDOW_DAYS = 2;
export const CONVERSION_SCORE = 60;

function hasConversionHint(description: string): boolean {
  const text = ` ${normalizeText(description)} `;
  return CONVERSION_HINTS.some((hint) => text.includes(hint.length <= 3 ? ` ${hint} ` : hint));
}

export interface ConversionOutcome {
  conversions: DetectedTransfer[];
  ambiguous: number;
}

/**
 * Finds currency conversions between the household's own accounts: an outflow in one currency and an inflow
 * in another, a day or two apart, where at least one side's text says it was an exchange. The amounts differ
 * by the (unknown) rate, so nothing here is ever confirmed automatically: every result is a suggestion.
 *
 * - Same day, equal counts per currency pair: paired in order of size (a larger outflow bought a larger inflow
 *   at a roughly constant rate). Equal amounts on both sides are interchangeable, so the pairing is harmless.
 * - Otherwise a pair is proposed only when each side has exactly one possible counterpart within the window.
 * - Anything else is counted as ambiguous and left for the person.
 */
export function detectConversions(candidates: readonly TransferCandidate[]): ConversionOutcome {
  const outflows = candidates.filter((c) => c.amountMinor < 0n);
  const inflows = candidates.filter((c) => c.amountMinor > 0n);
  const used = new Set<string>();
  const conversions: DetectedTransfer[] = [];
  let ambiguous = 0;

  const abs = (value: bigint) => (value < 0n ? -value : value);
  const push = (out: TransferCandidate, inc: TransferCandidate, days: number) => {
    used.add(out.id);
    used.add(inc.id);
    conversions.push({
      fromId: out.id,
      toId: inc.id,
      score: CONVERSION_SCORE + (days === 0 ? 10 : 0),
      reason: `currency conversion ${out.currency} → ${inc.currency}, ${days === 0 ? 'same day' : `${days} day(s) apart`}`,
      auto: false,
    });
  };
  const eligible = (out: TransferCandidate, inc: TransferCandidate) =>
    out.currency !== inc.currency &&
    out.accountId !== inc.accountId &&
    (hasConversionHint(out.description) || hasConversionHint(inc.description));

  // Same-day groups per currency pair.
  const dayGroups = new Map<string, { outs: TransferCandidate[]; ins: TransferCandidate[] }>();
  for (const out of outflows) {
    for (const inc of inflows) {
      if (out.transactionDate !== inc.transactionDate || !eligible(out, inc)) continue;
      const key = `${out.transactionDate}|${out.currency}|${inc.currency}`;
      const group = dayGroups.get(key) ?? { outs: [], ins: [] };
      if (!group.outs.includes(out)) group.outs.push(out);
      if (!group.ins.includes(inc)) group.ins.push(inc);
      dayGroups.set(key, group);
    }
  }
  for (const [, group] of [...dayGroups.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    if (group.outs.length !== group.ins.length) {
      ambiguous += Math.max(group.outs.length, group.ins.length);
      continue;
    }
    const outs = [...group.outs].sort((a, b) =>
      abs(a.amountMinor) === abs(b.amountMinor)
        ? a.id.localeCompare(b.id)
        : abs(a.amountMinor) < abs(b.amountMinor)
          ? -1
          : 1,
    );
    const ins = [...group.ins].sort((a, b) =>
      a.amountMinor === b.amountMinor
        ? a.id.localeCompare(b.id)
        : a.amountMinor < b.amountMinor
          ? -1
          : 1,
    );
    outs.forEach((out, index) => {
      const inc = ins[index];
      if (inc) push(out, inc, 0);
    });
  }

  // Leftovers: a unique counterpart within the window.
  const near = (a: TransferCandidate, b: TransferCandidate) =>
    Math.abs(daysBetween(a.transactionDate, b.transactionDate)) <= CONVERSION_WINDOW_DAYS;
  for (const out of [...outflows].sort((a, b) => a.id.localeCompare(b.id))) {
    if (used.has(out.id)) continue;
    const matches = inflows.filter(
      (inc) => !used.has(inc.id) && eligible(out, inc) && near(out, inc),
    );
    if (matches.length === 0) continue;
    const [only] = matches;
    const rivals = only
      ? outflows.filter((o) => !used.has(o.id) && eligible(o, only) && near(o, only)).length
      : 0;
    if (matches.length > 1 || !only || rivals > 1) {
      ambiguous += 1;
      continue;
    }
    push(out, only, Math.abs(daysBetween(out.transactionDate, only.transactionDate)));
  }
  return { conversions, ambiguous };
}
