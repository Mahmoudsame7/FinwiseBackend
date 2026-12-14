import { forwardRef, Inject, Injectable, NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import { CreateTransactionDto, CreateTransactionSchema, GetCategorySummaryDto, GetTransactionDto, GetTransactionSummaryDto, SearchTransactionsDto, SmsMessageDto, TransactionPeriod, UpdateTransactionDto } from './dto/create-transaction.dto';
import { Transaction, TransactionType } from './entities/transaction.entity';
import { DataSource } from 'typeorm';
import { Account } from '../account/entities/account.entity';
import { TransactionRepository } from './transaction.repository';
import { GoogleGenAI, Type } from '@google/genai';
import { AccountService } from '../account/account.service';
import { CategoryService } from '../category/category.service';
import { parseSms } from '../sms-parser/parse-sms';


@Injectable()
export class TransactionService {

  constructor(
    private readonly transactionRepository:TransactionRepository, private readonly dataSource: DataSource, @Inject(forwardRef(() => AccountService)) private readonly accountService: AccountService, private readonly categoryService: CategoryService) { }

  async create(userId: string, dto: CreateTransactionDto) {
    // Only an app default or one of the caller's own categories.
    await this.categoryService.assertUsableByUser(userId, dto.categoryId);

    return this.dataSource.transaction(async (manager) => {

      // 1. Get account and verify ownership
      const account = await manager.findOne(Account, {
        where: {
          id: dto.accountId,
          userId,
        },
      });

      if (!account) {
        throw new NotFoundException('Account not found');
      }

      // 2. Update account balance
      if (dto.type === TransactionType.EXPENSE) {
        account.balance -= dto.amount;
      } else {
        account.balance += dto.amount;
      }

      await manager.save(Account, account);

      // 3. Create transaction
      const transaction = manager.create(Transaction, {
        ...dto,
      });

      await manager.save(Transaction, transaction);

      return transaction;
    });


  }

  /** What the parser reads from the SMS; saves nothing. */
  parseSms(smsDto: SmsMessageDto) {
    return parseSms(smsDto.message, smsDto.receivedAt ? new Date(smsDto.receivedAt) : new Date());
  }

  /**
   * Parses a bank SMS and, when it is a completed transaction, records it on the user's
   * oldest account. Non-transactions (OTP, declined, offers…) return created: false, not an error.
   */
  async createTransactionFromSms(userId: string, smsDto: SmsMessageDto) {
    const parsed = this.parseSms(smsDto);

    if (!parsed.isTransaction) {
      return { created: false, reason: parsed.reason, parsed };
    }

    const amount = parsed.amount!;
    if (amount <= 0) {
      return { created: false, reason: 'amount is zero', parsed };
    }

    const accounts = await this.accountService.findAll(userId);
    if (!accounts.length) {
      throw new UnprocessableEntityException('Create an account before logging SMS transactions');
    }
    const account = [...accounts].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())[0];

    const categoryTitle = parsed.type === 'income' && parsed.isSalary ? 'Salary' : 'Uncategorized';
    const category = await this.categoryService.findByTitle(categoryTitle);
    if (!category) {
      throw new UnprocessableEntityException(`Category "${categoryTitle}" does not exist`);
    }

    const dto = CreateTransactionSchema.safeParse({
      accountId: account.id,
      title: parsed.title,
      amount,
      type: parsed.type,
      categoryId: category.id,
      note: smsDto.message,
      transactionTime: parsed.transactionTime,
    });
    if (!dto.success) {
      throw new UnprocessableEntityException({ message: 'Could not build a transaction from this SMS', parsed });
    }

    const transaction = await this.create(userId, dto.data);
    return { created: true, transaction, parsed };
  }


  findAll(userId:string) {
    return this.transactionRepository.findAll(userId)
  }

  async findOne(userId: string, transactionId: string) {
    const transaction  = await this.transactionRepository.findOne(userId,transactionId)

    if(!transaction){
      throw new NotFoundException("Transaction not found")
    }

    return transaction
  }

  async findByAccount(userId: string, accountId: string) {
    const res = await this.transactionRepository.findByAccount(userId,accountId)

    console.log(res)

    return res
  }

   async findAllSummary(
  userId: string
) {
  return this.transactionRepository.findAllPeriodSummary(userId)

}

  async findYearSummary(
  userId: string
) {
  return this.transactionRepository.findYearPeriodSummary(userId)

}

  async findMonthSummary(
  userId: string
) {
  return this.transactionRepository.findMonthPeriodSummary(userId)

}

  async findWeekSummary(
  userId: string
) {
  return this.transactionRepository.findWeekPeriodSummary(userId)

}

  /**
   * Each category's share of the caller's income or expense over a period, for a pie chart.
   * Numbers come back as numbers (not Postgres numeric strings); an empty period has categories: [].
   */
  async findCategorySummary(userId: string, dto: GetCategorySummaryDto) {
    const rows = await this.transactionRepository.findCategorySummary(userId, dto.period, dto.type);

    const categories = rows
      .filter((row) => row.categoryId !== null)
      .map((row) => ({
        categoryId: row.categoryId,
        title: row.title,
        total: Number(row.total),
        count: Number(row.count),
        percentage: Number(row.percentage),
      }));

    return {
      period: dto.period,
      type: dto.type,
      startDate: rows[0]?.start_date ?? null,
      endDate: rows[0]?.end_date ?? null,
      total: Math.round(categories.reduce((sum, c) => sum + c.total, 0) * 100) / 100,
      categories,
    };
  }

  async findByPeriod(
  userId: string,
  dto: GetTransactionDto,
) {
  

  return this.transactionRepository.findByPeriod(
    userId,
    dto
  );
}

async searchTransactions(
  userId: string,
  dto: SearchTransactionsDto,
) {
  

  return this.transactionRepository.searchTransactions(
    userId,
    dto
  );
}

  async update(
    userId: string,
    transactionId: string,
    dto: UpdateTransactionDto,
  ) {
    if (dto.categoryId) {
      await this.categoryService.assertUsableByUser(userId, dto.categoryId);
    }

    return this.dataSource.transaction(async (manager) => {

      // 1. Get existing transaction
      const transaction = await manager.findOne(Transaction, {
        where: {
          id: transactionId,
        },
      });

      if (!transaction) {
        throw new NotFoundException('Transaction not found');
      }

      // 2. Get current account and verify ownership
      const oldAccount = await manager.findOne(Account, {
        where: {
          id: transaction.accountId,
          userId,
        },
      });

      if (!oldAccount) {
        throw new NotFoundException(
          'Current transaction account not found',
        );
      }

      // 3. Determine new values
      const newAccountId = dto.accountId ?? transaction.accountId;
      const newAmount = dto.amount ?? transaction.amount;
      const newType = dto.type ?? transaction.type;

      // 4. Get new account
      let newAccount = oldAccount;

      if (newAccountId !== oldAccount.id) {
        newAccount = await manager.findOne(Account, {
          where: {
            id: newAccountId,
            userId,
          },
        });

        if (!newAccount) {
          throw new NotFoundException(
            'New transaction account not found',
          );
        }
      }

      // 5. Reverse old transaction from old account
      if (transaction.type === TransactionType.EXPENSE) {
        oldAccount.balance += transaction.amount;
      } else {
        oldAccount.balance -= transaction.amount;
      }

      // 6. Apply new transaction to new account
      if (newType === TransactionType.EXPENSE) {
        newAccount.balance -= newAmount;
      } else {
        newAccount.balance += newAmount;
      }

      // 7. Save accounts
      await manager.save(Account, oldAccount);

      if (newAccount.id !== oldAccount.id) {
        await manager.save(Account, newAccount);
      }

      // 8. Update transaction
      Object.assign(transaction, dto);

      await manager.save(Transaction, transaction);

      return transaction;
    });
  }

  async remove(userId: string, transactionId: string) {
    return this.dataSource.transaction(async (manager) => {
      const transaction = await manager.findOne(Transaction, {
        where: {
          id: transactionId,
        }
      });


      console.log('transaction with account data', transaction)

      if (!transaction) {
        throw new NotFoundException('Transaction not found');
      }

      // Verify ownership through account
      const account = await manager.findOne(Account, {
        where: {
          id: transaction.accountId,
          userId,
        },
      });

      if (!account) {
        throw new NotFoundException('Account not found');
      }

      // 1. Reverse old transaction
      if (transaction.type === TransactionType.EXPENSE) {
        account.balance += transaction.amount;
      } else {
        account.balance -= transaction.amount;
      }



      // 3. Update account
      await manager.save(Account, account);


      await manager.delete(Transaction, transactionId);


      return transaction;
    });
  }
}
