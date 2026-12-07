import { TransactionPeriod } from "../../transaction/dto/create-transaction.dto";

/**
 * Time zone of every calendar period (day, week, month, year, "today") in reports and filters.
 * Instants are stored in UTC; a time zone is only needed to decide which day an instant falls on.
 * Fixed to Cairo for now; see "Time zones" in docs/FEATURES.md for the per-user plan.
 */
export const REPORT_TIME_ZONE = 'Africa/Cairo';

/** Today's date in Cairo, as SQL. CURRENT_DATE would follow the DB server's time zone instead. */
export const CAIRO_TODAY = `(NOW() AT TIME ZONE '${REPORT_TIME_ZONE}')::date`;

/**
 * SQL for the instant a Cairo calendar day starts, from a SQL date expression.
 * Compare it with the raw transactionTime column (not a per-row ::date cast) so indexes stay usable.
 */
export function cairoDayStart(dateSql: string): string {
  return `((${dateSql})::timestamp AT TIME ZONE '${REPORT_TIME_ZONE}')`;
}

/** A range of Cairo calendar days as SQL date expressions: `start` inclusive, `end` exclusive. */
export interface CairoDateRange {
  start: string;
  end: string;
}

export const CAIRO_RANGES = {
  today: {
    start: CAIRO_TODAY,
    end: `${CAIRO_TODAY} + 1`,
  },
  // Today and the 6 days before it.
  last7Days: {
    start: `${CAIRO_TODAY} - 6`,
    end: `${CAIRO_TODAY} + 1`,
  },
  thisMonth: {
    start: `DATE_TRUNC('month', ${CAIRO_TODAY})::date`,
    end: `(DATE_TRUNC('month', ${CAIRO_TODAY}) + INTERVAL '1 month')::date`,
  },
  thisYear: {
    start: `DATE_TRUNC('year', ${CAIRO_TODAY})::date`,
    end: `(DATE_TRUNC('year', ${CAIRO_TODAY}) + INTERVAL '1 year')::date`,
  },
} satisfies Record<string, CairoDateRange>;

/**
 * Cairo calendar range of a GET /transaction/period filter; undefined means no date filter.
 *
 * Built in SQL rather than with `new Date()`: setHours()/getMonth() use the Node server's
 * time zone (UTC on Vercel), which put "today" on the wrong day for hours after Cairo midnight.
 */
export function getPeriodDates(period?: TransactionPeriod): CairoDateRange | undefined {
  switch (period) {
    case TransactionPeriod.DAILY:
      return CAIRO_RANGES.today;
    case TransactionPeriod.WEEKLY:
      return CAIRO_RANGES.last7Days;
    case TransactionPeriod.MONTHLY:
      return CAIRO_RANGES.thisMonth;
    case TransactionPeriod.YEARLY:
      return CAIRO_RANGES.thisYear;
    case TransactionPeriod.ALL:
    default:
      return undefined;
  }
}
