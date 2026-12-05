import { extractAmount } from './amount';
import { classify, SmsType, toTransactionType } from './classify';
import { cairoDate, cairoInstant, DateSource, extractDate, extractTime, ymdToIso } from './date';
import { buildTitle, Counterparty } from './title';

export interface ParsedSms {
  isTransaction: boolean;
  /** Why it was rejected, or which rule decided the type. */
  reason: string;
  amount: number | null;
  /** Detailed kind from the rules. */
  smsType: SmsType | null;
  /** What the app stores: income or expense. */
  type: 'income' | 'expense' | null;
  /** Calendar day in Africa/Cairo, YYYY-MM-DD. */
  date: string | null;
  dateSource: DateSource | null;
  /** Best guess at the moment of the transaction (ISO, UTC). */
  transactionTime: string | null;
  title: string | null;
  merchant: string | null;
  counterparty: Counterparty | null;
  isSalary: boolean;
}

/**
 * Reads a bank SMS. Pure: no I/O.
 * @param receivedAt when the phone got the SMS; used for missing years and dates.
 */
export function parseSms(text: string, receivedAt: Date = new Date()): ParsedSms {
  const amount = extractAmount(text);
  const c = classify(text, amount !== null);

  const empty: ParsedSms = {
    isTransaction: false, reason: c.reason, amount, smsType: null, type: null, date: null, dateSource: null,
    transactionTime: null, title: null, merchant: null, counterparty: null, isSalary: false,
  };
  if (!c.isTransaction || !c.type) return empty;

  const { date, source } = extractDate(text, receivedAt);
  const title = buildTitle(text, c.type, c.direction);

  // Time: from the text if written, else the arrival time when the date is the arrival day, else noon.
  let transactionTime: string | null = null;
  if (date) {
    const time = extractTime(text);
    if (time) {
      transactionTime = cairoInstant(date, time.hour, time.minute).toISOString();
    } else if (ymdToIso(date) === ymdToIso(cairoDate(receivedAt))) {
      transactionTime = receivedAt.toISOString();
    } else {
      transactionTime = cairoInstant(date, 12, 0).toISOString();
    }
  }

  return {
    isTransaction: true,
    reason: c.reason,
    amount,
    smsType: c.type,
    type: toTransactionType(c.type, c.direction),
    date: date ? ymdToIso(date) : null,
    dateSource: source,
    transactionTime,
    title: title.title,
    merchant: title.merchant,
    counterparty: title.counterparty,
    isSalary: title.isSalary,
  };
}
