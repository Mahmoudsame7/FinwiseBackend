import { Injectable } from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { Transaction, TransactionType } from "./entities/transaction.entity";
import { Repository } from "typeorm";
import { CategorySummaryPeriod, GetTransactionDto, SearchTransactionsDto } from "./dto/create-transaction.dto";
import { CAIRO_RANGES, CAIRO_TODAY, CairoDateRange, cairoDayStart, getPeriodDates } from "../Utilities/Helpers/HelperFunctions";

// Summaries use CAIRO_TODAY instead of CURRENT_DATE (which follows the DB server's time zone).
// Bucket joins compare the raw transactionTime with Cairo midnights (not a per-row ::date cast)
// so they can use IDX_transactions_account_time.

// Same ranges as week-summary / month-summary / year-summary. `all` has no bounds.
const CATEGORY_SUMMARY_RANGES: Record<CategorySummaryPeriod, CairoDateRange | null> = {
  [CategorySummaryPeriod.WEEK]: CAIRO_RANGES.last7Days,
  [CategorySummaryPeriod.MONTH]: CAIRO_RANGES.thisMonth,
  [CategorySummaryPeriod.YEAR]: CAIRO_RANGES.thisYear,
  [CategorySummaryPeriod.ALL]: null,
};

export interface CategorySummaryRow {
  // NULL on the single row returned for an empty period.
  categoryId: string | null;
  title: string | null;
  total: string | null;
  count: string | null;
  percentage: string | null;
  start_date: string | null;
  end_date: string | null;
}

@Injectable()
export class TransactionRepository {
  constructor(@InjectRepository(Transaction) private readonly repository: Repository<Transaction>) { }

  async findOne(userId: string, transactionId: string): Promise<Transaction | null> {
    return this.repository.findOne({
      where: {
        id: transactionId,
        account: {
          userId
        }
      },
      relations: {
        account: true,
      },
    })
  }

  async findAllPeriodSummary(userId: string) {
    const query = `
                    SELECT
            EXTRACT(
                YEAR FROM (
                t."transactionTime" AT TIME ZONE 'Africa/Cairo'
                )
            ) AS year,

            COALESCE(SUM(t.amount), 0) AS total,

            COALESCE(
                SUM(t.amount) FILTER (WHERE t.type = 'income'),
                0
            ) AS total_income,

            COALESCE(
                SUM(t.amount) FILTER (WHERE t.type = 'expense'),
                0
            ) AS total_expense,

           SUM(
        COALESCE(
          SUM(t.amount) FILTER (
            WHERE t.type = 'income'
          ),
          0
        )
      ) OVER () AS period_total_income,

      SUM(
        COALESCE(
          SUM(t.amount) FILTER (
            WHERE t.type = 'expense'
          ),
          0
        )
      ) OVER () AS period_total_expense

            FROM accounts a

            LEFT JOIN transactions t
            ON t."accountId" = a.id

            WHERE a."userId" = $1

            GROUP BY
            EXTRACT(
                YEAR FROM (
                t."transactionTime" AT TIME ZONE 'Africa/Cairo'
                )
            )

            ORDER BY year ASC;
        `
    return this.repository.query(query, [userId]);
  }

  async findYearPeriodSummary(userId: string) {

    const query = `
    WITH months AS (
      SELECT
        month_start::date AS month_start,

        (
          month_start
          + INTERVAL '1 month'
          - INTERVAL '1 day'
        )::date AS month_end

      FROM generate_series(
        DATE_TRUNC('year', ${CAIRO_TODAY}),
        DATE_TRUNC('year', ${CAIRO_TODAY})
          + INTERVAL '11 months',
        INTERVAL '1 month'
      ) AS month_start
    )

    SELECT
      m.month_start,
      m.month_end,

      TO_CHAR(m.month_start, 'Month') AS month_name,

      COALESCE(SUM(t.amount), 0) AS total,

      COALESCE(
        SUM(t.amount) FILTER (
          WHERE t.type = 'income'
        ),
        0
      ) AS total_income,

      COALESCE(
        SUM(t.amount) FILTER (
          WHERE t.type = 'expense'
        ),
        0
      ) AS total_expense,

      SUM(
        COALESCE(
          SUM(t.amount) FILTER (
            WHERE t.type = 'income'
          ),
          0
        )
      ) OVER () AS period_total_income,

      SUM(
        COALESCE(
          SUM(t.amount) FILTER (
            WHERE t.type = 'expense'
          ),
          0
        )
      ) OVER () AS period_total_expense

    FROM months m

    LEFT JOIN accounts a
      ON a."userId" = $1

    LEFT JOIN transactions t
      ON t."accountId" = a.id
      AND t."transactionTime" >= (m.month_start::timestamp AT TIME ZONE 'Africa/Cairo')
      AND t."transactionTime" <  ((m.month_end + 1)::timestamp AT TIME ZONE 'Africa/Cairo')

    GROUP BY
      m.month_start,
      m.month_end

    ORDER BY
      m.month_start ASC;
  `;

    return this.repository.query(query, [userId]);

  }
  async findMonthPeriodSummary(userId: string) {
    const query = `
   WITH weeks AS (
  SELECT
    week_start::date AS week_start,

    LEAST(
      (week_start + INTERVAL '6 days')::date,
      (
        DATE_TRUNC('month', ${CAIRO_TODAY})
        + INTERVAL '1 month'
        - INTERVAL '1 day'
      )::date
    ) AS week_end

  FROM generate_series(
    DATE_TRUNC('month', ${CAIRO_TODAY}),
    DATE_TRUNC('month', ${CAIRO_TODAY})
      + INTERVAL '1 month'
      - INTERVAL '1 day',
    INTERVAL '7 days'
  ) AS week_start
)

SELECT
  w.week_start,
  w.week_end,

  'Week ' || ROW_NUMBER() OVER (ORDER BY w.week_start) AS week_name,

  COALESCE(SUM(t.amount), 0) AS total,

  COALESCE(
    SUM(t.amount) FILTER (WHERE t.type = 'income'),
    0
  ) AS total_income,

  COALESCE(
    SUM(t.amount) FILTER (WHERE t.type = 'expense'),
    0
  ) AS total_expense,

  SUM(
    COALESCE(
      SUM(t.amount) FILTER (WHERE t.type = 'income'),
      0
    )
  ) OVER () AS period_total_income,

  SUM(
    COALESCE(
      SUM(t.amount) FILTER (WHERE t.type = 'expense'),
      0
    )
  ) OVER () AS period_total_expense

FROM weeks w

LEFT JOIN accounts a
  ON a."userId" = $1

LEFT JOIN transactions t
  ON t."accountId" = a.id
  AND t."transactionTime" >= (w.week_start::timestamp AT TIME ZONE 'Africa/Cairo')
  AND t."transactionTime" <  ((w.week_end + 1)::timestamp AT TIME ZONE 'Africa/Cairo')

GROUP BY
  w.week_start,
  w.week_end

ORDER BY
  w.week_start ASC;
  `;

    return this.repository.query(query, [userId]);
  }


  async findWeekPeriodSummary(userId: string) {
    const query = `
    WITH days AS (
      SELECT
        day::date AS date
      FROM generate_series(
        ${CAIRO_TODAY} - INTERVAL '6 days',
        ${CAIRO_TODAY},
        INTERVAL '1 day'
      ) AS day
    )

    SELECT
      d.date,

      TRIM(
        TO_CHAR(d.date, 'Day')
      ) AS day,

      TRIM(
        TO_CHAR(d.date, 'Month')
      ) AS month,

      COALESCE(
        SUM(t.amount),
        0
      ) AS total,

      COALESCE(
        SUM(t.amount) FILTER (
          WHERE t.type = 'income'
        ),
        0
      ) AS total_income,

      COALESCE(
        SUM(t.amount) FILTER (
          WHERE t.type = 'expense'
        ),
        0
      ) AS total_expense,

      SUM(
        COALESCE(
          SUM(t.amount) FILTER (
            WHERE t.type = 'income'
          ),
          0
        )
      ) OVER () AS period_total_income,

      SUM(
        COALESCE(
          SUM(t.amount) FILTER (
            WHERE t.type = 'expense'
          ),
          0
        )
      ) OVER () AS period_total_expense

    FROM days d

    LEFT JOIN accounts a
      ON a."userId" = $1

    LEFT JOIN transactions t
      ON t."accountId" = a.id
      AND t."transactionTime" >= (d.date::timestamp AT TIME ZONE 'Africa/Cairo')
      AND t."transactionTime" <  ((d.date + 1)::timestamp AT TIME ZONE 'Africa/Cairo')

    GROUP BY
      d.date

    ORDER BY
      d.date DESC;
  `;

    return this.repository.query(query, [userId]);
  }

  /**
   * Total, count and share of each category for one transaction type over a period.
   * Only categories with transactions are returned, largest first.
   *
   * Built for a screen that reloads often: one round trip, and the time filter compares
   * the raw transactionTime column with constant bounds (Cairo midnights), so Postgres can
   * use IDX_transactions_account_time instead of converting every row's timestamp.
   */
  async findCategorySummary(
    userId: string,
    period: CategorySummaryPeriod,
    type: TransactionType,
  ): Promise<CategorySummaryRow[]> {
    const range = CATEGORY_SUMMARY_RANGES[period];

    const bounds = range
      ? `SELECT (${range.start}) AS start_day, (${range.end}) AS end_day`
      : `SELECT NULL::date AS start_day, NULL::date AS end_day`;

    // Bounds are written inline (not read from the CTE) so Postgres treats them as constants
    // and can seek IDX_transactions_account_time by (accountId, time range) per account.
    const timeFilter = range
      ? `AND t."transactionTime" >= ${cairoDayStart(range.start)}
         AND t."transactionTime" <  ${cairoDayStart(range.end)}`
      : '';

    const query = `
      WITH bounds AS (${bounds}),

      per_category AS (
        SELECT
          t."categoryId",
          SUM(t.amount) AS total,
          COUNT(*) AS count
        FROM transactions t
        JOIN accounts a ON a.id = t."accountId"
        WHERE a."userId" = $1
          AND t.type = $2
          ${timeFilter}
        GROUP BY t."categoryId"
      )

      -- Driven from bounds so an empty period still returns one row (category fields NULL)
      -- carrying the dates: the client always gets the range in one round trip.
      SELECT
        pc."categoryId" AS "categoryId",
        c.title,
        pc.total,
        pc.count,
        ROUND(100 * pc.total / NULLIF(SUM(pc.total) OVER (), 0), 2) AS percentage,
        b.start_day::text AS start_date,
        (b.end_day - 1)::text AS end_date
      FROM bounds b
      LEFT JOIN (
        per_category pc
        JOIN catgories c ON c.id = pc."categoryId"
      ) ON TRUE
      ORDER BY pc.total DESC, c.title ASC;
    `;

    return this.repository.query(query, [userId, type]);
  }

  async findByPeriod(
    userId: string,
    dto: GetTransactionDto,
  ) {


    const page = dto.page ?? 1;
    const limit = dto.limit ?? 20;

    const skip = (page - 1) * limit;

    const query = this.repository
      .createQueryBuilder('transaction')
      .innerJoinAndSelect('transaction.account', 'account')
      .leftJoinAndSelect('transaction.category', 'category')
      .addSelect(
        `EXTRACT(
        YEAR FROM (
          transaction."transactionTime" AT TIME ZONE 'Africa/Cairo'
        )
      )`,
        'year',
      )
      .addSelect(
        `TRIM(
    TO_CHAR(
      transaction."transactionTime" AT TIME ZONE 'Africa/Cairo',
      'Month'
    )
  )`,
        'month',
      )
      .where('account.userId = :userId', { userId });


    // Cairo calendar range, computed by Postgres (see getPeriodDates). The expressions are
    // fixed SQL from a whitelist, never user input.
    const range = getPeriodDates(dto.period);

    if (range) {
      query
        .andWhere(`transaction.transactionTime >= ${cairoDayStart(range.start)}`)
        .andWhere(`transaction.transactionTime < ${cairoDayStart(range.end)}`);
    }
    if (dto.accountId) {
      query.andWhere(
        'transaction.accountId = :accountId',
        {
          accountId: dto.accountId,
        },
      );
    }

    if (dto.type) {
      query.andWhere(
        'transaction.type = :type',
        {
          type: dto.type,
        },
      );
    }

    if (dto.categoryId) {
      query.andWhere(
        'category.id = :id',
        {
          id: dto.categoryId,
        },
      );
    }

    const total = await query.getCount();

    const { entities, raw } = await query
      .orderBy('transaction.transactionTime', 'DESC')
      .addOrderBy('transaction.id', 'DESC')
      .skip(skip)
      .take(limit)
      .getRawAndEntities();

    console.log(entities)

    const data = entities.map((transaction, index) => ({
      ...transaction,
      year: Number(raw[index].year),
      month: raw[index].month,
    }));

    return {
      data,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
        hasNextPage: page * limit < total,
      },
    };
  }


  async searchTransactions(
    userId: string,
    dto: SearchTransactionsDto,
  ) {
    const page = dto.page ?? 1;
    const limit = dto.limit ?? 20;

    const skip = (page - 1) * limit;

    const query = this.repository
      .createQueryBuilder('transaction')
      .innerJoinAndSelect('transaction.account', 'account')
      .leftJoinAndSelect('transaction.category', 'category')
      .where('account.userId = :userId', { userId });

    // Account filter
    if (dto.accountId) {
      query.andWhere(
        'transaction.accountId = :accountId',
        {
          accountId: dto.accountId,
        },
      );
    }

    // Category filter
    if (dto.categoryId) {
      query.andWhere(
        'transaction.categoryId = :categoryId',
        {
          categoryId: dto.categoryId,
        },
      );
    }

    // Transaction type filter
    if (dto.type) {
      query.andWhere(
        'transaction.type = :type',
        {
          type: dto.type,
        },
      );
    }

    // Search transaction title
    if (dto.searchTerm?.trim()) {
      query.andWhere(
        'transaction.title ILIKE :search',
        {
          search: `%${dto.searchTerm.trim()}%`,
        },
      );
    }

    // Date filter - Cairo calendar date, ignoring time
    if (dto.date) {
      query.andWhere(
        `CAST(transaction."transactionTime" AT TIME ZONE 'Africa/Cairo' AS DATE) = :date`,
        {
          date: dto.date,
        },
      );
    }

    const [transactions, total] = await query
      .orderBy('transaction.transactionTime', 'DESC')
      .addOrderBy('transaction.id', 'DESC')
      .skip(skip)
      .take(limit)
      .getManyAndCount();



    return {
      data: transactions,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
        hasNextPage: page * limit < total,
      },
    };
  }

  async getTotalExpenses(userId: string): Promise<number> {
    const result = await this.repository
      .createQueryBuilder('transaction')
      .innerJoin('transaction.account', 'account')
      .select(
        'COALESCE(SUM(transaction.amount), 0)',
        'totalExpenses',
      )

      .where('account.userId = :userId', { userId })
      .andWhere('transaction.type = :type', {
        type: TransactionType.EXPENSE,
      })
      .getRawOne();

    return Number(result.totalExpenses);
  }

  async getTotalIncome(userId: string): Promise<number> {
    const result = await this.repository
      .createQueryBuilder('transaction')
      .innerJoin('transaction.account', 'account')
      .select(
        'COALESCE(SUM(transaction.amount), 0)',
        'totalExpenses',
      )

      .where('account.userId = :userId', { userId })
      .andWhere('transaction.type = :type', {
        type: TransactionType.INCOME,
      })
      .getRawOne();

    return Number(result.totalExpenses);
  }

  async getLastWeekIncome(userId: string): Promise<number> {
    const result = await this.repository
      .createQueryBuilder('transaction')
      .innerJoin('transaction.account', 'account')
      .select(
        'COALESCE(SUM(transaction.amount), 0)',
        'totalExpenses',
      )
      .where('account.userId = :userId', { userId })
      .andWhere('transaction.type = :type', {
        type: TransactionType.INCOME,
      })
      .andWhere(
        `transaction.transactionTime >= (DATE_TRUNC('day', NOW() AT TIME ZONE 'Africa/Cairo') - INTERVAL '6 days') AT TIME ZONE 'Africa/Cairo'`,
      )
      .andWhere(
        `transaction.transactionTime < (DATE_TRUNC('day', NOW() AT TIME ZONE 'Africa/Cairo') + INTERVAL '1 day') AT TIME ZONE 'Africa/Cairo'`,
      )
      .getRawOne();

    
    return Number(result.totalExpenses);
  }



  async findByAccount(userId: string, accountId: string): Promise<Transaction[]> {
    return this.repository.find({
      where: {
        account: {
          id: accountId,
          userId: userId
        }
      },
      relations: {
        account: true,
      },
    })
  }

  async findAll(userId: string): Promise<Transaction[]> {
    return this.repository.find({
      where: {

        account: {
          userId
        }
      },
      relations: {
        account: true,
      },
    })
  }

}