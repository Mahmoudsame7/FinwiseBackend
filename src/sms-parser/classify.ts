// Keyword rules: is this SMS a completed transaction, and which kind?
// They replace the two ML models of the Python parser.

import { normalizeForExtraction, WB_END, WB_START } from './normalize';

/** purchase/withdrawal/transfer-out → expense, income/transfer-in → income (see toTransactionType). */
export type SmsType = 'expense' | 'income' | 'transfer' | 'withdrawal';

const ar = (word: string) => `${WB_START}${word}${WB_END}`;

// Messages that mention money but are not a completed transaction. Any match rejects the SMS.
const REJECT: { reason: string; pattern: RegExp }[] = [
  {
    reason: 'declined or failed',
    pattern: /رفض|مرفوض|لم تتم|لم يتم|فشل|فاشل|عدم كفاية|غير مقبول|\b(?:declined|not (?:completed|processed|approved|successful)|failed|unsuccessful|rejected|insufficient|attempted)\b/iu,
  },
  {
    reason: 'verification code',
    pattern: /\bOTP\b|رمز التحقق|رمز التفعيل|كود التفعيل|كلمة المرور|الرقم السري|\b(?:verification code|one[- ]time|password|PIN)\b/iu,
  },
  {
    reason: 'offer or advertisement',
    pattern: new RegExp(`${ar('عرض')}|احصل على|استمتع|\\b(?:offer|discounts?|enjoy|promo(?:tion)?)\\b`, 'iu'),
  },
  {
    reason: 'future or informational',
    pattern: /سيتم|يمكنك|الحد الأدنى|الحد اليومي|تذكير|موعد سداد|يستحق|مستحق|يرجى توفير|\b(?:will be|scheduled|you can|can now|minimum|reminder|limit has been|is due|due date|due on)\b/iu,
  },
  {
    reason: 'balance notice',
    pattern: /رصيد حسابك الحالي|\b(?:your (?:current |available )*balance is|current available balance)\b/iu,
  },
];

// Words saying money actually moved. A transaction needs one of these and an amount.
const WITHDRAWAL = /سحب|\bwithdraw(?:al|n)?\b|\bcash\b.*\bATM\b/iu;
const INCOMING = new RegExp(
  [
    'استلام', 'إيداع', 'ايداع', 'إضافة', 'اضافة', 'وارد', 'استرداد', 'استرجاع', 'مرتجع', 'راتب', 'مرتب',
    '(?:إلى|الى|في|فى|ل)\\s*حسابك', 'لحسابك',
    '\\b(?:received|credited|credit alert|incoming|deposit(?:ed)?|refund(?:ed)?|reversal|cashback|salary|payroll)\\b',
  ].join('|'),
  'iu',
);
const TRANSFER = /تحويل|حوالة|إرسال|ارسال|انستا\s?باي|\b(?:transfer(?:red)?|sent|insta\s?pay|IPA)\b/iu;
const EXPENSE = /خصم|شراء|سداد|دفع|مشتريات|\b(?:purchase[sd]?|charged|debit(?:ed)?|spent|paid|payment|POS|bought)\b/iu;

export interface Classification {
  isTransaction: boolean;
  type: SmsType | null;
  /** For transfers: money in or out. */
  direction: 'in' | 'out' | null;
  /** Why it isn't a transaction, or which rule decided the type. */
  reason: string;
}

export function classify(rawText: string, hasAmount: boolean): Classification {
  const text = normalizeForExtraction(rawText);

  for (const { reason, pattern } of REJECT) {
    if (pattern.test(text)) return { isTransaction: false, type: null, direction: null, reason };
  }

  const no = (reason: string): Classification => ({ isTransaction: false, type: null, direction: null, reason });

  let result: Classification | null = null;
  if (WITHDRAWAL.test(text)) {
    result = { isTransaction: true, type: 'withdrawal', direction: 'out', reason: 'withdrawal keyword' };
  } else if (INCOMING.test(text)) {
    // Incoming transfers are income, as in the dataset ("تم تحويل مبلغ ... إلى حسابك من X").
    const isTransfer = TRANSFER.test(text);
    result = {
      isTransaction: true,
      type: isTransfer ? 'transfer' : 'income',
      direction: 'in',
      reason: isTransfer ? 'incoming transfer keyword' : 'incoming keyword',
    };
  } else if (TRANSFER.test(text)) {
    result = { isTransaction: true, type: 'transfer', direction: 'out', reason: 'transfer keyword' };
  } else if (EXPENSE.test(text)) {
    result = { isTransaction: true, type: 'expense', direction: 'out', reason: 'expense keyword' };
  }

  if (!result) return no('no transaction keyword');
  if (!hasAmount) return no('no amount found');
  return result;
}

/** The app stores only income/expense. */
export function toTransactionType(type: SmsType, direction: 'in' | 'out' | null): 'income' | 'expense' {
  if (type === 'income') return 'income';
  if (type === 'transfer' && direction === 'in') return 'income';
  return 'expense';
}
