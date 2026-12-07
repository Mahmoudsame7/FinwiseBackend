import { Transaction } from '../../transaction/entities/transaction.entity';
import { User } from '../../user/entities/user.entity';
import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  OneToMany,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

export enum AccountType {
    CASH = "cash",
    BANK_ACCOUNT = "bank_account",
}

@Entity('accounts')
// Every user-scoped query starts from accounts.userId.
@Index('IDX_accounts_user', ['userId'])
export class Account {
  @PrimaryGeneratedColumn("uuid")
  id: string;

  @Column({ type: 'uuid' })
  userId: string;

  @ManyToOne(() => User, (user) => user.accounts, {
    nullable: false,
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'userId' })
  user: User;


  @Column({ nullable: true })
  name: string;

  @Column({
    type: "enum",
    enum: AccountType,
    default: AccountType.CASH,
  })
  type: AccountType;

  @OneToMany(() => Transaction, (transaction) => transaction.accountId)
  transactions: Transaction[];


  @Column({
    type: 'numeric',
    precision: 14,
    scale: 2,
    nullable: false,
    // Postgres returns numeric as a string ("12.50"); expose it as a number.
    transformer: { to: (value: number) => value, from: (value: string | null) => (value === null ? null : Number(value)) },
  })
  initialBalance: number;

  @Column({
    type: 'numeric',
    precision: 14,
    scale: 2,
    nullable: false,
    // Postgres returns numeric as a string ("12.50"); expose it as a number.
    transformer: { to: (value: number) => value, from: (value: string | null) => (value === null ? null : Number(value)) },
  })
  balance: number;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}