// Merchant / counterparty extraction and transaction titles.
// Ported from the Python parser (title_extraction.py). Patterns use the "u" flag, and
// WB_START/WB_END where Python's Unicode-aware \b mattered for Arabic words.

import { amountRegex, normalizeForExtraction, stripChars, TIME_SOURCE, WB_END } from './normalize';
import type { SmsType } from './classify';

// Marks "something was here" (amount, date, time) so a name capture stops at it.
const GAP = '‖';

const MONTHS =
  '(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?' +
  '|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?' +
  '|يناير|فبراير|مارس|أبريل|ابريل|مايو|يونيو|يوليو|أغسطس|اغسطس|سبتمبر|أكتوبر|اكتوبر|نوفمبر|ديسمبر)';
const DATE_RE = new RegExp(
  '(?<!\\d)(?:' +
    '\\d{4}[-/.]\\d{1,2}[-/.]\\d{1,2}' +
    '|\\d{1,2}[\\s/\\-.]*' + MONTHS + '(?:[\\s/\\-.,]*\\d{2,4})?' +
    '|\\d{1,2}[/\\-.]\\d{1,2}(?:[/\\-.]\\d{2,4})?' +
  ')(?!\\d)',
  'giu',
);

/** Normalized text with amounts, times and dates replaced by GAP. */
function prepare(text: string): string {
  return normalizeForExtraction(text)
    .replace(amountRegex(), ` ${GAP} `)
    .replace(new RegExp(TIME_SOURCE, 'gu'), ` ${GAP} `)
    .replace(DATE_RE, ` ${GAP} `)
    .replace(/\s+/g, ' ')
    .trim();
}

// ---------------------------------------------------------------------------
// Merchant
// ---------------------------------------------------------------------------

// Where a name ends.
const STOP =
  '(?=\\s*(?:' + GAP +
  '|[,;:!؟?|()]|\\.(?:\\s*$|\\s+(?![A-Z]))|\\s-\\s|$' +
  '|\\s(?:on|via|using|with|ref|card|credited|debited|if|avail|balance|bal|thank|thanks|call|for inquiries|date)\\b' +
  '|\\s(?:يوم|في|فى|بتاريخ|ب?بطاق|الرصيد|رصيد|المتاح|عبر|بواسطة|الى بطاقتك|إلى بطاقتك|لبطاقتك|برقم|رقم مرجعي' +
  '|شكرا|شكراً|للاستفسار|لمزيد|اذا|إذا)' +
  '))';
const NAME = '(?<m>[^\\s' + GAP + '][^' + GAP + ']*?)';

// Most specific anchors first.
const MERCHANT_PATTERNS = [
  // "NETFLIX - purchase amount 120 EGP"
  '^' + NAME + '\\s+-\\s+(?:purchase|payment)\\b',
  // "charged at X", "spent at X", "POS transaction: EGP 50 at X"
  '\\b(?:charged|spent|paid|purchase|transaction|used|payment)\\b[^' + GAP + ']*?' + GAP + '?\\s*\\bat\\s+' + NAME + STOP,
  '(?:^|\\s)at\\s+' + NAME + STOP,
  // "Payment to X"
  '\\bpayment\\b[^.]*?\\bto\\s+' + NAME + STOP,
  // "Refund of 45 EGP from SPOTIFY"
  '\\b(?:refund|reversal|cashback)\\b[^.]*?\\bfrom\\s+' + NAME + STOP,
  // "Card 1234 purchase 50 EGP X"
  '\\bpurchase\\s*' + GAP + '\\s*(?<m>[A-Za-z\\u0600-\\u06FF][^' + GAP + ']*?)' + STOP,
  // "عند X", "لدى X"
  '(?:^|\\s)(?:عند|لدى|لدي)\\s+' + NAME + STOP,
  // "شراء ... من X", "استرداد ... من X"
  '(?:شراء|استرداد|استرجاع|مرتجع)[^' + GAP + ']*?' + GAP + '?\\s*من\\s+(?!حساب|ماكين|بطاقت|ATM)' + NAME + STOP,
  // "سداد مبلغ ... الى X"
  '(?:سداد|دفع)[^' + GAP + ']*?' + GAP + '?\\s*(?:الى|إلى|لصالح|ل)\\s+(?!حساب)' + NAME + STOP,
  // "خصم 50 EGP بطاقة 1234 X", "تم الخصم ... الة رقم BOAW746 X"
  '(?:خصم|شراء)[^.]*?(?:بطاقة|الة رقم|آلة رقم|ماكينة رقم)\\s*(?:رقم\\s*)?[*xX]*[A-Za-z]{0,6}\\d{3,}\\s+' + NAME + STOP,
].map((p) => new RegExp(p, 'iu'));

const NOT_MERCHANT =
  /^(?:your|the|a|an|account|card|atm|cash|حساب|حسابك|بطاقتك|ماكينة|الصراف|ATM\s*\w*|xx+\d*|\*+\d*|\d+)$/iu;

const BANK_PREFIX = /^(?:الاهلي|الأهلي|بنك مصر|CIB|QNB|NBE|Banque Misr|HSBC|ADCB|AAIB|بنك القاهرة)\s*:\s*/iu;

function cleanName(name: string | undefined): string | null {
  if (!name) return null;
  const cleaned = stripChars(name, ' .-:،,*').replace(/\s+/g, ' ');
  if (cleaned.length < 2 || cleaned.length > 60 || NOT_MERCHANT.test(cleaned)) return null;
  if (!/[A-Za-z\u0600-\u06FF]/u.test(cleaned)) return null;
  return cleaned;
}

/** The merchant in a card / purchase / refund SMS, or null. */
export function extractMerchant(text: string): string | null {
  const prepared = prepare(text).replace(BANK_PREFIX, '');
  for (const pattern of MERCHANT_PATTERNS) {
    const name = cleanName(pattern.exec(prepared)?.groups?.m);
    if (name) return name;
  }
  return null;
}

// ---------------------------------------------------------------------------
// Transfer counterparty
// ---------------------------------------------------------------------------

export type CounterpartyKind = 'person' | 'ipa' | 'phone' | 'account';
export type Direction = 'in' | 'out';

export interface Counterparty {
  name: string;
  kind: CounterpartyKind;
  direction: Direction;
}

const IPA = '(?<ipa>[\\w.\\-]+@[\\w.\\-]+)'; // ahmed.m@instapay
const PHONE = '(?<phone>(?:\\+?2)?01[0125]\\d{8}|01[0125][\\d*xX]{6,8})';
const MASKED = '(?<acct>(?:[xX*]+|\\.{2,})\\s?\\d{3,4})(?!\\d)';
const PERSON = "(?<name>[A-Za-z\\u0600-\\u06FF][A-Za-z\\u0600-\\u06FF.'\\s]*?)";
const ACCOUNT_WORDS = '(?:account|acc|acct|a/c|wallet|mobile|number|card|حساب|محفظة|محفظه|رقم|موبايل|بطاقة)';

const OUT_HINT =
  /\b(?:sent|transfer(?:red)? to|outgoing|to\b)|تم (?:إرسال|ارسال|تحويل)|إلى|الى|لصالح|حوالة صادرة/iu;
const IN_HINT =
  /\b(?:received|incoming|credited|from)\b|استلام|وارد|إيداع|ايداع|إضافة|اضافة|من\s+(?!حساب|رقم)/iu;

function counterpartyPatterns(direction: Direction): RegExp[] {
  const lead = direction === 'out' ? '(?:\\bto\\b|\\bfor\\b|إلى|الى|لصالح|ل\\s)' : '(?:\\bfrom\\b|\\bby\\b|من|بواسطة)';
  return [
    lead + '\\s*(?:IPA\\s*:?\\s*)?' + IPA,
    lead + '\\s*(?:' + ACCOUNT_WORDS + '\\s*)*(?:\\s*:)?\\s*' + PHONE,
    lead + '\\s*(?:' + ACCOUNT_WORDS + '\\s*)*(?:\\s*:)?\\s*' + MASKED,
    lead + '\\s+(?!(?:' + ACCOUNT_WORDS + '|your|you|حسابك|another)' + WB_END + ')' + PERSON + STOP,
  ].map((p) => new RegExp(p, 'iu'));
}

const NOT_PERSON = new RegExp(
  '^(?:your account|another account|account|instapay|انستاباي|حساب آخر|حساب اخر|حسابك' +
    '|التحويل.*|transfer|bank|the bank|ATM.*|you|me)$',
  'iu',
);

function guessDirection(prepared: string): Direction | null {
  const out = OUT_HINT.exec(prepared);
  const inc = IN_HINT.exec(prepared);
  if (out && (!inc || out.index <= inc.index)) return 'out';
  if (inc) return 'in';
  return null;
}

/** Who money was sent to / received from in a transfer SMS, or null. */
export function extractCounterparty(text: string, direction?: Direction): Counterparty | null {
  const prepared = prepare(text).replace(BANK_PREFIX, '');
  const dir = direction ?? guessDirection(prepared) ?? 'out';

  for (const pattern of counterpartyPatterns(dir)) {
    const g = pattern.exec(prepared)?.groups;
    if (!g) continue;
    if (g.ipa) return { name: g.ipa, kind: 'ipa', direction: dir };
    if (g.phone) return { name: g.phone, kind: 'phone', direction: dir };
    if (g.acct) return { name: `••${g.acct.replace(/\D/g, '')}`, kind: 'account', direction: dir };
    const name = cleanName(g.name);
    if (name && !NOT_PERSON.test(name)) return { name, kind: 'person', direction: dir };
  }
  return null;
}

// ---------------------------------------------------------------------------
// Title
// ---------------------------------------------------------------------------

const SALARY = /\bsalary\b|\bpayroll\b|راتب|مرتب/iu;
const INSTAPAY = /insta\s?pay|انستا\s?باي|إنستاباي|\bIPA\b/iu;
const WALLET = /\bwallet\b|محفظ|vodafone cash|فودافون كاش/iu;
const REFUND = /\brefund|\breversal|cashback|استرداد|استرجاع|مرتجع/iu;
const BILL = /\bbill\b|سداد|فاتورة|fawry|فوري/iu;

export interface TitleResult {
  title: string;
  merchant: string | null;
  counterparty: Counterparty | null;
  isSalary: boolean;
}

function transferLabel(text: string): string {
  if (INSTAPAY.test(text)) return 'InstaPay transfer';
  if (WALLET.test(text)) return 'Wallet transfer';
  return 'Transfer';
}

/**
 * A short title for the transaction. `type` and `direction` come from classify().
 */
export function buildTitle(text: string, type: SmsType, direction: Direction | null): TitleResult {
  const isSalary = SALARY.test(text);

  if (type === 'withdrawal') {
    return { title: 'ATM withdrawal', merchant: null, counterparty: null, isSalary };
  }

  if (type === 'transfer') {
    const dir = direction ?? 'out';
    const counterparty = extractCounterparty(text, dir);
    const label = transferLabel(text);
    let title: string;
    if (counterparty) {
      const prep = counterparty.direction === 'out' ? 'to' : 'from';
      title = counterparty.kind === 'account'
        ? `${label} ${prep} account ${counterparty.name}`
        : `${label} ${prep} ${counterparty.name}`;
    } else if (dir === 'in') {
      title = label === 'Transfer' ? 'Incoming transfer' : `Incoming ${label}`;
    } else {
      title = label === 'Transfer' ? 'Outgoing transfer' : label;
    }
    if (dir === 'in' && isSalary) title = 'Salary';
    return { title, merchant: null, counterparty, isSalary };
  }

  const merchant = extractMerchant(text);

  if (type === 'income') {
    let title: string;
    if (merchant && REFUND.test(text)) title = `Refund from ${merchant}`;
    else if (isSalary) title = 'Salary';
    else if (merchant) title = merchant;
    else if (REFUND.test(text)) title = 'Refund';
    else title = 'Deposit';
    return { title, merchant, counterparty: null, isSalary };
  }

  let title: string;
  if (merchant) title = merchant;
  else if (BILL.test(text)) title = 'Bill payment';
  else title = /card|بطاق|POS|شراء/iu.test(text) ? 'Card purchase' : 'Payment';
  return { title, merchant, counterparty: null, isSalary };
}
