// Text helpers shared by the SMS extractors.

const EASTERN_DIGITS = '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹';

/**
 * Arabic/Persian digits → 0-9, Arabic decimal/thousands marks → "." / ",", spaces around "EGP"
 * (banks write "chargedEGP 100", "100.00EGP"), collapsed whitespace.
 */
export function normalizeForExtraction(text: string): string {
  let out = '';
  for (const ch of String(text)) {
    const i = EASTERN_DIGITS.indexOf(ch);
    out += i >= 0 ? String(i % 10) : ch;
  }
  return out
    .replace(/٫/g, '.')
    .replace(/٬/g, ',')
    .replace(/egp/gi, ' EGP ')
    .replace(/\s+/g, ' ')
    .trim();
}

// JavaScript's \b and \w only know ASCII letters. Python's (which the original parser used)
// also treat Arabic letters as word characters. Use these around words that may be Arabic.
export const WORD_CHAR = '[\\p{L}\\p{N}_]';
export const WB_START = `(?<!${WORD_CHAR})`;
export const WB_END = `(?!${WORD_CHAR})`;

/** Python's str.strip(chars). */
export function stripChars(text: string, chars: string): string {
  let start = 0;
  let end = text.length;
  while (start < end && chars.includes(text[start])) start++;
  while (end > start && chars.includes(text[end - 1])) end--;
  return text.slice(start, end);
}

// Currency: EGP, LE, L.E., جنيه, جنيه مصري, ج.م
// No letter check before "EGP": banks write "isEGP 250" / "alert:EGP 190".
export const CURRENCY =
  '(?:EGP(?![A-Za-z])|(?<![A-Za-z])L\\.?E\\.?(?![A-Za-z])' +
  '|(?<![\\u0600-\\u06FF])(?:جنيه(?:ا|اً)?(?:\\s*مصري)?|ج\\.?\\s?م\\.?)(?![\\u0600-\\u06FF]))';

// 1,234.50 | 1 234.50 | 1234.5 | 50
export const NUMBER = '(?:\\d{1,3}(?:[ ,]\\d{3}(?!\\d))+(?:\\.\\d{1,2})?|\\d+(?:\\.\\d{1,2})?)';

/** An amount next to a currency, either order. Groups a1/a2 hold the number. */
export function amountRegex(flags = 'giu'): RegExp {
  return new RegExp(
    `(?:${CURRENCY}\\s*(?<a1>${NUMBER})|(?<![A-Za-z\\d,.])(?<a2>${NUMBER})\\s*${CURRENCY})`,
    flags,
  );
}

export const TIME_SOURCE = '(?<!\\d)(\\d{1,2}):(\\d{2})(?::\\d{2})?(?:\\s*([AaPp])\\.?[Mm]\\.?|\\s*(ص|م)(?![\\u0600-\\u06FF]))?(?!\\d)';
