import { forwardRef, Module } from '@nestjs/common';
import { TransactionService } from './transaction.service';
import { TransactionController } from './transaction.controller';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Transaction } from './entities/transaction.entity';
import { JwtModule } from '@nestjs/jwt';
import { AccountModule } from '../account/account.module';
import { TransactionRepository } from './transaction.repository';
import { CategoryModule } from '../category/category.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([Transaction]),
    JwtModule,
    CategoryModule,
    forwardRef(() => AccountModule),
  ],
  controllers: [TransactionController],
  providers: [TransactionService,TransactionRepository],
  exports: [TransactionService,TransactionRepository]
})
export class TransactionModule {}
