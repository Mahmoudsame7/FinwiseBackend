import z from "zod";
import { TransactionType } from "../entities/transaction.entity";
import { CreateAccountSchema } from "../../account/dto/create-account.dto";

export enum TransactionPeriod {
  DAILY = 'daily',
  WEEKLY = 'weekly',
  MONTHLY = 'monthly',
  YEARLY = 'yearly',
  ALL = 'all'
}


// Required fields match the NOT NULL columns on `transactions`.
// accountId/categoryId are uuid columns and amount is numeric(14,2),
// so bad values are rejected here with a 400 instead of failing in Postgres with a 500.
export const CreateTransactionSchema = z.object({
    accountId: z.uuid(),
    title: z.string().trim().min(1),
    amount: z.number().positive(),
    type: z.enum(TransactionType),
    categoryId: z.uuid(),
    note: z.string().nullable().optional(),
    transactionTime: z.string().refine((value) => !Number.isNaN(Date.parse(value)), {
      message: 'transactionTime must be a valid date',
    }),
})



// POST /transaction/sms and /transaction/sms/parse
export const SmsMessageSchema = z.object({
  message: z.string().trim().min(1),
  // When the phone received the SMS (ISO 8601). Used when the text has no date or no year.
  // Defaults to the time of the request.
  receivedAt: z.string().refine((value) => !Number.isNaN(Date.parse(value)), {
    message: 'receivedAt must be a valid date',
  }).optional(),
})

export const SearchTransactionsSchema = z.object({
  categoryId: z.string().nullable().optional(),
  accountId: z.string().nullable().optional(),
  type:z.enum(TransactionType).nullable().optional(),
  date: z.string().optional(),
  searchTerm: z.string().nullable().optional(),
  page: z.coerce.number().int().positive().default(1),
  limit: z.coerce.number().int().positive().max(100).default(20),
});

export const GetTransactionsSchema = z.object({
  categoryId: z.string().optional(),
  accountId: z.string().optional(),
  type:z.enum(TransactionType).optional(),
  period: z.enum(TransactionPeriod).optional(),
  page: z.coerce.number().int().positive().default(1),
  limit: z.coerce.number().int().positive().max(100).default(20),
});

export const GetTransactionsSummarySchema = z.object({
  period: z.enum(TransactionPeriod),
});

export const  UpdateTransactionSchema = CreateTransactionSchema.partial()


export type SmsMessageDto = z.infer<typeof SmsMessageSchema>
export type SearchTransactionsDto = z.infer<typeof SearchTransactionsSchema>
export type GetTransactionSummaryDto = z.infer<typeof GetTransactionsSummarySchema>
export type GetTransactionDto = z.infer<typeof GetTransactionsSchema>
export type CreateTransactionDto = z.infer<typeof CreateTransactionSchema>
export type UpdateTransactionDto = z.infer<typeof UpdateTransactionSchema>