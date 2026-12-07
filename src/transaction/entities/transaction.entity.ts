import { Account } from '../../account/entities/account.entity';
import { Category } from '../../category/entities/category.entity';
import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  OneToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

export enum TransactionType {
    INCOME = "income",
    EXPENSE = "expense",
}

@Entity('transactions')
// Reports filter by account (through accounts.userId) and a time range.
// Hosted DB: create it first with scripts/sql/2026-12-07-report-indexes.sql (CONCURRENTLY, no write lock).
@Index('IDX_transactions_account_time', ['accountId', 'transactionTime'])
export class Transaction {
  @PrimaryGeneratedColumn("uuid")
  id: string;

  @Column({ type: 'uuid' })
  accountId: string;

  @ManyToOne(() => Account, (account) => account.transactions, {
    nullable: false,
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'accountId' })
  account: Account;

  @Column({
    type: "enum",
    enum: TransactionType,
    default: TransactionType.EXPENSE,
  })
  type: TransactionType;

  @Column({ nullable: false })
  title: string;

  @Column({
    type: 'numeric',
    precision: 14,
    scale: 2,
    nullable: false,
    // Postgres returns numeric as a string ("12.50"); expose it as a number.
    transformer: { to: (value: number) => value, from: (value: string | null) => (value === null ? null : Number(value)) },
  })
  amount: number;

  @Column({ nullable: true })
  note: string;

  @ManyToOne(
    () => Category,
    (category) => category.transactions,
    {
      nullable: false,
      onDelete: 'RESTRICT',
    },
  )
  @JoinColumn({ name: 'categoryId' })
  category: Category;

  @Column({ nullable: false })
  categoryId: string;

  @Column({nullable: false,type:'timestamptz'})
  transactionTime: Date;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}