import { TransactionPeriod } from '../../transaction/dto/create-transaction.dto';
import { CAIRO_RANGES, cairoDayStart, getPeriodDates } from './HelperFunctions';

describe('getPeriodDates', () => {
  it.each([
    [TransactionPeriod.DAILY, CAIRO_RANGES.today],
    [TransactionPeriod.WEEKLY, CAIRO_RANGES.last7Days],
    [TransactionPeriod.MONTHLY, CAIRO_RANGES.thisMonth],
    [TransactionPeriod.YEARLY, CAIRO_RANGES.thisYear],
  ])('%s maps to a Cairo range', (period, range) => {
    expect(getPeriodDates(period)).toBe(range);
  });

  it('has no date filter for all or no period', () => {
    expect(getPeriodDates(TransactionPeriod.ALL)).toBeUndefined();
    expect(getPeriodDates(undefined)).toBeUndefined();
  });

  it('builds every range from the Cairo date, never the server time zone', () => {
    for (const { start, end } of Object.values(CAIRO_RANGES)) {
      for (const sql of [start, end]) {
        expect(sql).toContain(`NOW() AT TIME ZONE 'Africa/Cairo'`);
        expect(sql).not.toMatch(/CURRENT_DATE/);
      }
    }
    expect(cairoDayStart('d')).toBe(`((d)::timestamp AT TIME ZONE 'Africa/Cairo')`);
  });
});
