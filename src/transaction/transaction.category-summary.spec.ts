import { TransactionService } from './transaction.service';
import { CategorySummaryPeriod, GetCategorySummarySchema } from './dto/create-transaction.dto';
import { TransactionType } from './entities/transaction.entity';
import { CategorySummaryRow } from './transaction.repository';

describe('TransactionService.findCategorySummary', () => {
  const findCategorySummary = jest.fn<Promise<CategorySummaryRow[]>, [string, CategorySummaryPeriod, TransactionType]>();
  const service = new TransactionService({ findCategorySummary } as any, {} as any, {} as any, {} as any);

  beforeEach(() => findCategorySummary.mockReset());

  it('converts Postgres numeric strings to numbers and adds the total', async () => {
    findCategorySummary.mockResolvedValue([
      { categoryId: 'c1', title: 'Food', total: '120.50', count: '3', percentage: '66.85', start_date: '2026-12-01', end_date: '2026-12-07' },
      { categoryId: 'c2', title: 'Transport', total: '59.75', count: '2', percentage: '33.15', start_date: '2026-12-01', end_date: '2026-12-07' },
    ]);

    const result = await service.findCategorySummary('u1', { period: CategorySummaryPeriod.WEEK, type: TransactionType.EXPENSE });

    expect(findCategorySummary).toHaveBeenCalledWith('u1', 'week', 'expense');
    expect(result).toEqual({
      period: 'week',
      type: 'expense',
      startDate: '2026-12-01',
      endDate: '2026-12-07',
      total: 180.25,
      categories: [
        { categoryId: 'c1', title: 'Food', total: 120.5, count: 3, percentage: 66.85 },
        { categoryId: 'c2', title: 'Transport', total: 59.75, count: 2, percentage: 33.15 },
      ],
    });
  });

  it('returns an empty list with the range when the period has no transactions', async () => {
    findCategorySummary.mockResolvedValue([
      { categoryId: null, title: null, total: null, count: null, percentage: null, start_date: '2026-12-01', end_date: '2026-12-31' },
    ]);

    const result = await service.findCategorySummary('u1', { period: CategorySummaryPeriod.MONTH, type: TransactionType.INCOME });

    expect(result).toEqual({ period: 'month', type: 'income', startDate: '2026-12-01', endDate: '2026-12-31', total: 0, categories: [] });
  });
});

describe('GetCategorySummarySchema', () => {
  it('defaults to the week of expenses', () => {
    expect(GetCategorySummarySchema.parse({})).toEqual({ period: 'week', type: 'expense' });
  });

  it('rejects unknown periods', () => {
    expect(GetCategorySummarySchema.safeParse({ period: 'weekly' }).success).toBe(false);
  });
});
