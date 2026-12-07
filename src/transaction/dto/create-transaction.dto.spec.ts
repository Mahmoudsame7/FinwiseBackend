import { CreateTransactionSchema, UpdateTransactionSchema } from './create-transaction.dto';

describe('transactionTime validation', () => {
  const base = {
    accountId: '8a8a3fbb-cd2d-461f-a390-1c4b6055e144',
    categoryId: '3e9a8067-7b9b-46ea-b0fc-758b7a2bf651',
    title: 'Coffee',
    amount: 45,
    type: 'expense',
  };

  it.each(['2026-12-07T08:30:00Z', '2026-12-07T08:30:00.123Z', '2026-12-07T10:30:00+02:00'])(
    'accepts %s',
    (transactionTime) => {
      expect(CreateTransactionSchema.safeParse({ ...base, transactionTime }).success).toBe(true);
      expect(UpdateTransactionSchema.safeParse({ transactionTime }).success).toBe(true);
    },
  );

  // No offset means Postgres would pick the DB server's time zone.
  it.each(['2026-12-07T10:30:00', '2026-12-07T10:30:00.000', '2026-12-07', 'Dec 7 2026'])(
    'rejects %s',
    (transactionTime) => {
      expect(CreateTransactionSchema.safeParse({ ...base, transactionTime }).success).toBe(false);
      expect(UpdateTransactionSchema.safeParse({ transactionTime }).success).toBe(false);
    },
  );
});
