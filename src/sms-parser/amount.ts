import { amountRegex, NUMBER, normalizeForExtraction } from './normalize';

export interface AmountCandidate {
  value: number;
  index: number;
  score: number;
}

// Words just before a number that say it is the transaction amount...
const POSITIVE = [
  'خصم', 'سحب', 'شراء', 'تحويل', 'ايداع', 'إيداع', 'مبلغ', 'بقيمة', 'استلام', 'إضافة', 'اضافة', 'ارسال', 'إرسال',
  'debit', 'credit', 'charged', 'purchase', 'withdraw', 'transfer', 'paid', 'received', 'payment', 'amount',
];
// ...and words that say it is something else (balance, limit).
const NEGATIVE = ['رصيد', 'المتاح', 'الحد', 'balance', 'avail', 'limit'];

const CONTEXT_CHARS = 40;

/** Every currency amount in the text, scored: higher = more likely the transaction amount. */
export function findAmounts(text: string): AmountCandidate[] {
  const normalized = normalizeForExtraction(text);
  const results: AmountCandidate[] = [];
  let prevEnd = 0;

  for (const m of normalized.matchAll(amountRegex())) {
    const raw = m.groups?.a1 ?? m.groups?.a2;
    if (!raw) continue;
    const value = Number(raw.replace(/[ ,]/g, ''));
    if (!Number.isFinite(value)) continue;

    const start = m.index ?? 0;
    const left = normalized.slice(Math.max(prevEnd, start - CONTEXT_CHARS), start).toLowerCase();
    const score =
      POSITIVE.filter((w) => left.includes(w)).length - 3 * NEGATIVE.filter((w) => left.includes(w)).length;

    results.push({ value, index: start, score });
    prevEnd = start + m[0].length;
  }
  return results;
}

// No currency written: "خصم مبلغ 500 من حسابك", "بقيمة 430"
const BARE_AMOUNT = new RegExp(`(?:بمبلغ|مبلغ|بقيمة|قيمة|amount of|amount)\\s*:?\\s*(${NUMBER})(?![\\d/:-])`, 'iu');

/** The transaction amount, or null. */
export function extractAmount(text: string): number | null {
  const candidates = findAmounts(text);
  if (candidates.length) {
    // first one wins on ties
    return candidates.reduce((best, c) => (c.score > best.score ? c : best)).value;
  }
  const bare = normalizeForExtraction(text).match(BARE_AMOUNT);
  return bare ? Number(bare[1].replace(/[ ,]/g, '')) : null;
}
