# Backend Features

A NestJS + TypeORM (PostgreSQL) backend for a personal finance app ("FinwiseBackend"). Users sign up, log in with JWTs, hold money accounts (cash / bank), and record income and expense transactions grouped by category. The server keeps account balances in sync with transactions and produces period summaries for charts.

- [Architecture](#architecture)
- [Data model](#data-model)
- [1. Users and registration](#1-users-and-registration)
- [2. Login and JWT authentication](#2-login-and-jwt-authentication)
- [3. Accounts](#3-accounts)
- [4. Categories](#4-categories)
- [5. Transactions](#5-transactions)
- [6. Reports and summaries](#6-reports-and-summaries)
- [7. Search and filtered listing](#7-search-and-filtered-listing)
- [8. SMS transaction parsing](#8-sms-transaction-parsing)
- [9. Shared utilities](#9-shared-utilities)
- [10. Deployment](#10-deployment)
- [Known issues](#known-issues)

---

## Architecture

Each feature is a Nest module under `src/` with the same layers:

| Layer | Role |
|---|---|
| `*.controller.ts` | HTTP routes, guards, request validation |
| `*.service.ts` | Business rules (ownership checks, balance updates, hashing) |
| `*.repository.ts` | Database queries (TypeORM repository / query builder / raw SQL) |
| `dto/*.dto.ts` | Zod schemas and inferred TypeScript types for request bodies |
| `entities/*.entity.ts` | TypeORM table definitions |

Modules registered in [app.module.ts](../src/app.module.ts): `UsersModule`, `LoginModule`, `AccountModule`, `RefreshTokenModule`, `TransactionModule`, `CategoryModule`. The database connection uses `autoLoadEntities`. It connects with `DATABASE_URL` when that is set (Neon), otherwise to the local Postgres. `synchronize` (create/alter tables from the entities on startup) is on by default only for the local DB; `DB_SYNCHRONIZE=true|false` overrides it.

Request validation uses a custom Zod-based [ValidationPipe](../src/Utilities/validation.pipe.ts) (not Nest's class-validator pipe). Invalid input returns `400 Validation failed`.

All dates in reports are bucketed in the **`Africa/Cairo`** time zone.

## Data model

```
User 1 ──── * Account 1 ──── * Transaction * ──── 1 Category
User 1 ──── * Category   (custom categories; defaults have no user)
```

| Table | Key columns |
|---|---|
| `users` | `id` (uuid), `email` (unique), `password` (bcrypt hash), `firstName`, `lastName`, `mobileNumber`, `dateOfBirth` |
| `accounts` | `id`, `userId` → users (cascade delete), `name`, `type` (`cash` \| `bank_account`), `initialBalance`, `balance` (both `numeric(14,2)`) |
| `transactions` | `id`, `accountId` → accounts (cascade delete), `type` (`income` \| `expense`), `title`, `amount` (`numeric(14,2)`), `note`, `categoryId` → categories (restrict delete), `transactionTime` (timestamptz) |
| `catgories` | `id`, `title`, `userId` → users (nullable, cascade delete): `NULL` = app default category shared by everyone, set = a user's own category |
| `refresh_tokens` | `id`, `userId`, `refreshToken`, `expiresAt` |

Every table also has `createdAt` / `updatedAt`. Planned, not built yet: `users.timeZone`, see [§11 Time zones](#11-time-zones).

---

## 1. Users and registration

Files: [src/user/](../src/user/)

| Method | Route | Auth | Description |
|---|---|---|---|
| `POST` | `/users` | none | Register a new user |
| `GET` | `/users/:id` | access token, own id | Get your own user (password hash removed) |
| `PATCH` | `/users/:id` | access token, own id | Update your own profile (password hash removed) |
| `PATCH` | `/users/:id/password` | access token | Change your own password |

**Register** — body validated by `createUserSchema`:

```json
{
  "firstName": "string",
  "lastName": "string",
  "email": "valid email",
  "password": "min 8 chars",
  "mobileNumber": "E.164, e.g. +201001234567",
  "dateOfBirth": "date string"
}
```

Behavior:
- Rejects a duplicate email with `409 Email already exists`.
- Lowercases the email and hashes the password with bcrypt (cost 12).
- Logs the user in immediately: returns `{ user, accessToken, refreshToken }` (without `password`) and stores the refresh token.

**Change password** — `PATCH /users/:id/password`, body `{ "currentPassword": "string", "newPassword": "8–72 chars, different from current" }` (`changePasswordSchema`). `:id` must be the caller's own id from the access token.

| Result | Status |
|---|---|
| Changed — returns `{ "message": "Password changed", "accessToken", "refreshToken" }` | `200` |
| Bad body (new password too short/long or same as current) or `:id` not a UUID | `400` |
| Wrong `currentPassword` | `401 Current password is incorrect` |
| No token, or `:id` is someone else | `403` |
| User no longer exists | `404` |

On success every refresh token the user had is revoked, so other devices are logged out at their next refresh (within 1 minute, when their access token expires). The response carries a fresh token pair for the device that made the change; store it in place of the old one.

**Update** — any subset of the register fields except `password` (`updateUserSchema`); use `PATCH /users/:id/password` to change it. Other keys, `password` and `id` included, are dropped. The email is lowercased and must not be taken (`409`). `GET` and `PATCH /users/:id` return `403` when `:id` isn't the caller's own id, `400` for a non-UUID id or invalid fields, `404 User not found` if the user does not exist.

## 2. Login and JWT authentication

Files: [src/login/](../src/login/), [src/refresh-token/](../src/refresh-token/), [src/auth/auth.module.ts](../src/auth/auth.module.ts), [src/Utilities/Guards/](../src/Utilities/Guards/)

| Method | Route | Auth | Description |
|---|---|---|---|
| `POST` | `/login` | none | Log in with email + password |
| `POST` | `/login/refresh-token` | refresh token in body | Get a new access/refresh token pair |

**Login** — body `{ "email": "...", "password": "..." }`. Looks up the user by lowercase email, compares with bcrypt, and returns `{ user, accessToken, refreshToken }`; `user` has the password hash removed. An unknown email and a wrong password both return `401 Invalid credentials` and take the same time: for an unknown email the password is compared against a dummy bcrypt hash (same cost, 12), so response timing doesn't reveal whether an email is registered.

**Tokens**

| Token | Secret (env var) | Lifetime | Payload |
|---|---|---|---|
| Access | `JWT_SECRET` | 1 minute | `{ userId, email }` |
| Refresh | `JWT_REFRESH_SECRET` | 5 minutes | `{ userId, email }` |

Each refresh token issued is saved in `refresh_tokens` with its expiry.

**Refresh** — body `{ "refreshToken": "..." }`. The `Refresh` guard verifies the JWT signature, then the service checks the user still exists and the token exists in the database and has not expired. Returns a new `{ accessToken, refreshToken }`. Old refresh tokens are not revoked.

**Protecting routes** — the `Authorize` guard reads `Authorization: Bearer <accessToken>`, verifies it, and puts the payload on `request.user`. Controllers read the caller with the `@User('userId')` decorator ([user.decorator.ts](../src/Utilities/user.decorator.ts)). A missing header returns `403`; an invalid/expired token returns `401`.

## 3. Accounts

Files: [src/account/](../src/account/) — all routes require `Authorization: Bearer <accessToken>`.

| Method | Route | Description |
|---|---|---|
| `POST` | `/account` | Create an account for the caller |
| `GET` | `/account` | List the caller's accounts |
| `GET` | `/account/summary` | Dashboard totals (see below) |
| `GET` | `/account/:id` | Get one of the caller's accounts |
| `PATCH` | `/account/:id` | Update one of the caller's accounts |
| `DELETE` | `/account/:id` | Delete an account (its transactions are cascade-deleted) |

**Create** body (`CreateAccountSchema`); `PATCH` accepts any subset:

```json
{
  "name": "string",
  "type": "cash | bank_account",
  "initialBalance": 0,
  "balance": 0
}
```

Every read/update/delete is scoped to the caller's `userId`, so users cannot see or change other users' accounts.

**Summary** (`GET /account/summary`) returns:

```json
{
  "totalBalance": 0,     // sum of balance across all the user's accounts
  "totalExpense": 0,     // sum of all expense transactions
  "totalIncome": 0,      // sum of all income transactions
  "lastWeekIncome": 0    // income in the 7 days before today (today excluded)
}
```

## 4. Categories

Files: [src/category/](../src/category/). There are two kinds of category, told apart by `catgories.userId`:

- **Default categories** (`userId` `NULL`) come with the app and every user sees them. Managed through `/category`, which has no authentication.
- **User categories** (`userId` set) are created by one user and visible only to them. Managed through `/user-category` ([user-category.controller.ts](../src/category/user-category.controller.ts)), which requires a token.

A transaction's `categoryId` must be a default or one of the caller's own categories: `POST` / `PATCH /transaction` return `404 Category not found` otherwise. The SMS import only uses defaults (`Salary`, `Uncategorized`).

**Default categories** — `/category`, body `{ "title": "string" }`:

| Method | Route | Description |
|---|---|---|
| `POST` | `/category` | Create a default category |
| `GET` | `/category` | List default categories (user categories are not included) |
| `GET` | `/category/:id` | Get a default category (`404` if missing or a user category) |
| `PATCH` | `/category/:id` | Rename a default category |
| `DELETE` | `/category/:id` | Delete a default category (`409` if transactions use it) |

**User categories** — `/user-category`, `Authorization: Bearer <access token>`. `title` is trimmed, 1–100 characters (`400 Validation failed` otherwise); `:id` must be a UUID (`400`).

| Method | Route | Description |
|---|---|---|
| `POST` | `/user-category` | Create a category owned by the caller — body `{ "title": "Gym" }`. `200` with the category |
| `GET` | `/user-category` | The caller's own categories, by title |
| `GET` | `/user-category/available` | Defaults then the caller's own, each by title, each with `isDefault` — for a category picker |
| `GET` | `/user-category/:id` | One of the caller's categories (`404` for a default or another user's) |
| `PATCH` | `/user-category/:id` | Rename — body `{ "title": "string" }` |
| `DELETE` | `/user-category/:id` | Delete — returns `{ "deleted": true }`; `409` if transactions use it (move or delete them first) |

Titles are unique per user, case-insensitively, and can't repeat a default's title: creating or renaming to `food` when `Food` is a default, or to a title the user already has, returns `409`. Different users can use the same title. Deleting a user deletes their categories (`ON DELETE CASCADE`).

```json
// GET /user-category/available
[
  { "id": "8a8a…", "title": "Food", "userId": null, "isDefault": true, "createdAt": "…", "updatedAt": "…" },
  { "id": "51c2…", "title": "Gym", "userId": "e0f1…", "isDefault": false, "createdAt": "…", "updatedAt": "…" }
]
```

Hosted DB (no `synchronize`): run [scripts/sql/2026-12-14-user-categories.sql](../scripts/sql/2026-12-14-user-categories.sql) before deploying.

## 5. Transactions

Files: [src/transaction/](../src/transaction/) — all routes require a bearer token.

| Method | Route | Description |
|---|---|---|
| `POST` | `/transaction` | Create a transaction and update the account balance |
| `GET` | `/transaction` | List all the caller's transactions, or `?accountId=` for one account |
| `GET` | `/transaction/:id` | Get one transaction (with its account) |
| `PATCH` | `/transaction/:id` | Edit a transaction and rebalance accounts |
| `DELETE` | `/transaction/:id` | Delete a transaction and reverse its balance effect |

**Create** body (`CreateTransactionSchema`):

```json
{
  "accountId": "uuid",
  "title": "string",
  "amount": 100,                       // positive
  "type": "income | expense",
  "categoryId": "uuid",
  "note": "optional string",
  "transactionTime": "2026-12-07T10:30:00+02:00"
}
```

All fields except `note` are required. `accountId` and `categoryId` must be valid UUIDs, `title` must be non-empty, `amount` must be a positive number (stored as `numeric(14,2)`, so more than 2 decimals are rounded by Postgres), and `transactionTime` must be an ISO 8601 date-time with `Z` or an offset (`2026-12-07T08:30:00Z`, `2026-12-07T10:30:00+02:00`, optional fractional seconds). A time with no offset (`2026-12-07T10:30:00`, which is what Dart's `toIso8601String()` gives for a local `DateTime`), an offset without a colon (`+0200`) or a missing seconds field is rejected, because Postgres would otherwise read it in the DB server's time zone. It is stored as an instant and returned in UTC (`…Z`). Anything else returns `400 Validation failed`. **Update** (`UpdateTransactionSchema`) accepts any subset of these fields with the same rules; only `note` can be set to `null`.

**Balance bookkeeping** — create, update and delete each run inside one database transaction, so the balance and the transaction row change together or not at all:

- **Create:** verifies the account belongs to the caller, then adds `amount` to the balance for income or subtracts it for expense.
- **Update:** reverses the old amount/type on the old account, then applies the new amount/type to the new account. Moving a transaction to another account is supported; the target account must also belong to the caller.
- **Delete:** reverses the transaction's effect on its account, then deletes the row.

## 6. Reports and summaries

All require a bearer token and return rows from raw PostgreSQL queries. Each row has `total`, `total_income`, `total_expense`, plus `period_total_income` and `period_total_expense` (the totals across every row of the response, repeated on each row). Empty buckets are returned with `0` so charts have no gaps. Days, weeks, months and years are Cairo calendar periods (`Africa/Cairo`), whatever the database server's time zone.

| Route | Buckets | Extra fields per row |
|---|---|---|
| `GET /transaction/week-summary` | Last 7 days including today, newest first | `date`, `day` (e.g. `Monday`), `month` |
| `GET /transaction/month-summary` | 7-day chunks of the current month, starting on the 1st | `week_start`, `week_end`, `week_name` (`Week 1`…) |
| `GET /transaction/year-summary` | 12 months of the current year | `month_start`, `month_end`, `month_name` |
| `GET /transaction/all-summary` | One row per year that has transactions | `year` |

**Category share (pie chart)** — `GET /transaction/category-summary` (query string, `GetCategorySummarySchema`). Each category's share of the caller's income or expense over the same periods as the summaries above, so a screen can show the bar chart and the pie side by side.

| Param | Values |
|---|---|
| `period` | `week` (last 7 days incl. today, as `week-summary`), `month` (current calendar month), `year` (current calendar year), `all`. Default `week`. |
| `type` | `expense` (default) or `income`. One type at a time. |

Unlike the summaries above, numbers come back as numbers. Only categories with transactions in the period are listed, largest total first; an empty period returns `categories: []` with the dates still set. `percentage` is rounded to 2 decimals per category, so the list can add up to 99.99 or 100.01.

```json
{
  "period": "week",
  "type": "expense",
  "startDate": "2026-12-01",
  "endDate": "2026-12-07",
  "total": 180.25,
  "categories": [
    { "categoryId": "8a8a…", "title": "Food", "total": 120.5, "count": 3, "percentage": 66.85 },
    { "categoryId": "3e9a…", "title": "Transport", "total": 59.75, "count": 2, "percentage": 33.15 }
  ]
}
```

`startDate` / `endDate` are inclusive and `null` for `all`. The query uses the indexes `IDX_accounts_user` and `IDX_transactions_account_time`; on the hosted DB create them with `scripts/sql/2026-12-07-report-indexes.sql`.

## 7. Search and filtered listing

**Filter by period** — `GET /transaction/period` (query string, `GetTransactionsSchema`):

| Param | Values |
|---|---|
| `period` | `daily` (today), `weekly` (last 7 days incl. today), `monthly` (current calendar month), `yearly` (current calendar year), `all`. Omit for all time. Cairo calendar days, computed by Postgres. |
| `accountId`, `categoryId`, `type` | Optional filters |
| `page`, `limit` | Defaults `1` / `20`, max limit `100` |

Each item includes its `account`, `category`, plus computed `year` and `month` (Cairo time).

**Search** — `POST /transaction/search` (JSON body, `SearchTransactionsSchema`):

| Field | Meaning |
|---|---|
| `searchTerm` | Case-insensitive substring match on `title` |
| `date` | `YYYY-MM-DD`, matched against the Cairo calendar date |
| `accountId`, `categoryId`, `type` | Optional filters |
| `page`, `limit` | Defaults `1` / `20`, max `100` |

Both return results newest first with this envelope:

```json
{
  "data": [ ... ],
  "pagination": { "page": 1, "limit": 20, "total": 57, "totalPages": 3, "hasNextPage": true }
}
```

## 8. SMS transaction parsing

Bank SMS (Arabic, English or mixed) are parsed inside the app by [src/sms-parser/](../src/sms-parser/): regex extraction ported from the earlier Python parser, plus keyword rules in place of its two ML models. No external service or API key is used. The iOS app's "Log SMS Expense" Shortcut action calls `POST /transaction/sms`.

Both routes need the access token and take:

```json
{ "message": "<bank SMS text>", "receivedAt": "2026-12-05T18:30:00+02:00" }
```

`receivedAt` (optional, ISO 8601, defaults to the request time) is when the phone got the SMS. It fills in a missing year (`07/09`) and is the date when the text has none (`تم الآن خصم ...`).

| Route | Purpose |
|---|---|
| `POST /transaction/sms` | Parses and, for a completed transaction, records it |
| `POST /transaction/sms/parse` | Returns only what the parser read; saves nothing (for testing) |

**What the parser returns** (`parsed`): `isTransaction`, `reason` (why it was rejected, or which rule set the type), `amount`, `smsType` (`expense` / `income` / `transfer` / `withdrawal`), `type` (`income` / `expense`, what is stored), `date` (Cairo calendar day), `dateSource` (`text` / `received_at`), `transactionTime`, `title`, `merchant`, `counterparty` (`{ name, kind: person|ipa|phone|account, direction: in|out }`), `isSalary`.

**Rules** ([classify.ts](../src/sms-parser/classify.ts)):
- Rejected first, whatever else they say: declined/failed (`رفض`, `لم تتم`, `not approved`, `attempted`…), verification codes (`OTP`, `رمز التحقق`…), offers (`عرض`, `offer`, `discount`…), future or informational notices (`سيتم`, `يستحق`, `will be`, `limit`…), balance notices.
- Otherwise the first group that matches sets the type: withdrawal (`سحب`, `withdrawal`), incoming (`استلام`, `إيداع`, `إلى حسابك`, `credited`, `received`, `refund`…), outgoing transfer (`تحويل`, `إرسال`, `transfer`, `InstaPay`…), expense (`خصم`, `شراء`, `سداد`, `charged`, `purchase`, `POS`…). No match, or no amount, is not a transaction.
- Stored type: incoming and incoming transfers are `income`; purchases, withdrawals and outgoing transfers are `expense`.
- Amount: the currency amount with the best context (words like `خصم` / `purchase` before it; `رصيد` / `balance` count against). Without a currency, a number after `مبلغ` / `بقيمة` / `amount`.
- Time: the time written in the SMS; else `receivedAt` when the date is the arrival day; else noon Cairo time.

**Recording** (`POST /transaction/sms`):
- Not a transaction → `200 { "created": false, "reason": "...", "parsed": {...} }`.
- Otherwise it creates the transaction through the same `create` as `POST /transaction` (balance updated in the same DB transaction) and returns `200 { "created": true, "transaction": {...}, "parsed": {...} }`.
- Account: the user's oldest account. Category: `Salary` for salary income, otherwise `Uncategorized` (looked up by title). The amount is kept with its piastres (`654.50`). The SMS text is saved as the transaction's `note`.
- `422` when the user has no account or the category doesn't exist; `400` for an empty `message` or a bad `receivedAt`.

Checked against the labelled files in the Python project's `bank_sms_dataset/` (validation, test, train2): transaction/non-transaction, type and amount matched every message. Those messages are generated from templates, so real SMS from other banks may need new keywords.

`TransactionModule` and `AccountModule` import each other (the service needs `AccountService.findAll`), so both module imports and the `AccountService` / `TransactionRepository` injections use `forwardRef`. `TransactionModule` imports `CategoryModule`, which exports `CategoryService`.

## 9. Shared utilities

Under [src/Utilities/](../src/Utilities/):

| File | Purpose | In use |
|---|---|---|
| `validation.pipe.ts` | Zod schema validation pipe | Yes |
| `Guards/authorize.guard.ts` | Access-token guard | Yes |
| `Guards/refresh.guard.ts` | Refresh-token guard | Yes |
| `user.decorator.ts` | `@User()` / `@User('userId')` param decorator | Yes |
| `Helpers/HelperFunctions.ts` | Cairo calendar ranges as SQL: `REPORT_TIME_ZONE`, `CAIRO_TODAY`, `CAIRO_RANGES`, `cairoDayStart()`, and `getPeriodDates()` for `/transaction/period` | Yes |
| `LoggingInterceptor.ts` | Logs request duration | Only on `ProductController` |
| `RoleDecorator.ts` | `@Roles()` metadata | Declared, never enforced |
| `Logger.ts`, `HttpExceptionFilter.ts`, `Configuration.ts`, `DatabaseConfig.ts` | Middleware, error filter, config loaders | Not wired up |

`GET /` returns a debug echo of the request (body, params, query, headers, IP, host).

The `product` module is a Nest learning scaffold (returns placeholder strings) and is **not** registered in `AppModule`, so its routes are not served.

## 10. Deployment

- **Local:** `npm run start:dev`, listens on `PORT` or `3000` on all interfaces. Uses `DATABASE_URL` if it is set in `.env`; remove it to use the local Postgres at `localhost:5432`, database `FinwiseBackend`.
- **Database:** hosted on Neon (pooled connection string in `DATABASE_URL`, SSL from `sslmode=require` in the URL). `synchronize` is off there unless `DB_SYNCHRONIZE=true`.
- **Vercel:** [vercel.json](../vercel.json) routes every request to [api/index.ts](../api/index.ts), which boots the Nest app once per cold start on an Express adapter with CORS enabled.
- `src/app.datasource.ts` is a TypeORM CLI data source for migrations (`src/migrations/`); no migrations exist yet.

Environment variables are loaded from `.env` (git-ignored) by `ConfigModule.forRoot()`: `PORT`, `DATABASE_PASSWORD`, `JWT_SECRET`, `JWT_REFRESH_SECRET`, `DATABASE_URL` (hosted DB; when set it replaces the local one), `DB_SYNCHRONIZE` (optional, `true`/`false`). On Vercel, set them in the project settings.

## 11. Time zones

A full walk-through with a real example (how one `period=daily` request becomes UTC bounds) is in [Timezone.md](Timezone.md).

**Two different questions, two different answers.**

- **When did it happen?** An instant, the same everywhere. `transactionTime` is a `timestamptz` (Postgres stores it in UTC), the API requires `Z` or an offset when writing it, and returns it in UTC (`…Z`). The app converts it to the phone's time zone for display. No server time zone is involved.
- **Which day, week, month or year does it belong to, and what is "today"?** That has no answer without a time zone: `2026-12-06T23:30:00Z` is Dec 6 in UTC but Dec 7 in Cairo. Every report and period filter answers it in **`Africa/Cairo`** (`REPORT_TIME_ZONE` in `Helpers/HelperFunctions.ts`).

**Rules for new code**

- Never take "today" or a day boundary from a server default: not `CURRENT_DATE` / `NOW()::date` (DB session time zone: UTC on Neon, the Mac's locally), not `new Date().setHours(0)` / `getMonth()` (Node's time zone: UTC on Vercel). Use `CAIRO_TODAY` and `CAIRO_RANGES`.
- Filter with `cairoDayStart(...)` against the raw `transactionTime` column rather than casting each row to a date, so `IDX_transactions_account_time` is used.
- Use IANA names (`Africa/Cairo`), never fixed offsets (`+02:00`): Egypt has daylight saving time again since 2023, so Cairo is `+02:00` in winter and `+03:00` in summer.

**Planned: `users.timeZone`**

Today every user's days are Cairo days. That is right while all users are in Egypt, and wrong for anyone else: a transaction at 01:00 in Dubai (23:00 Cairo) is shown by the app at 01:00 but counted in the previous day's bar and pie slice, and "today" rolls over an hour late. The fix is a per-user setting:

- Column `users.timeZone` (`varchar`, IANA name, default `'Africa/Cairo'`, so nothing changes for existing users). The app sets it from the device at sign-up and the user can change it in settings. Validate it against `pg_timezone_names` (or `Intl.supportedValuesOf('timeZone')`); reject offsets like `+02:00`.
- Reports and filters take it as a query parameter (`AT TIME ZONE $n`) in place of the `'Africa/Cairo'` literal. As a bound parameter it can't inject SQL and doesn't stop index use. `REPORT_TIME_ZONE`, `CAIRO_TODAY` and `cairoDayStart()` are the places to change, plus the remaining `'Africa/Cairo'` literals in `transaction.repository.ts` (bucket joins, `year` / `month` labels, search by `date`).
- A stored setting rather than a per-request header from the device: a user's reports stay the same across devices and while travelling, instead of last week's chart changing when they land somewhere else.
- `parseSms` also reads SMS dates as Cairo time (Egyptian bank messages); that can stay Cairo.

---

## Known issues

Found while documenting. Fixed since: `GET` / `PATCH /users/:id` now need a token for that same user (anyone could change any user, password included), secrets moved to `.env` (no JWT secret fallbacks left), the password hash is stripped from every user response, and login returns the same response, with the same timing, for an unknown email and a wrong password.

**Security**
- An old Postgres password is still in git history (commented out in `app.module.ts` in commits `f11ec6d` and `6e6d371`), and the repo has a GitHub remote. Change that database password if it is still in use.
- `POST /users` returns `409 Email already exists`, which reveals whether an email is registered. Neither `/login` nor `/users` is rate-limited, so both can be hit with unlimited guesses.
- `POST /refresh-token` (the `RefreshTokenController`) is unauthenticated and lets anyone insert rows into `refresh_tokens`.
- Default category routes (`/category`) have no auth, so anyone can create, rename or delete default categories. `/user-category` is authenticated.
- `/login` body validation is commented out.

**Correctness**

Fixed since: `GET /transaction/period?period=yearly` and `period=all` returned no transactions (no date range was built for them) and `daily` / `weekly` / `monthly` used the Node server's time zone; all now use Cairo days. The summaries took "today" from the DB server's time zone; they now use Cairo too. `GET /transaction/month-summary` now only counts the caller's transactions, `AccountService.update` / `remove` throw `NotFoundException`, `LoginService.refreshToken` checks for a missing token before using it, and `CreateTransactionSchema` now requires the NOT NULL fields and checks UUIDs, amounts and dates, so bad input returns `400` instead of `500`.

- `RefreshToken.userId` is declared with `@PrimaryGeneratedColumn`, making it part of a composite primary key.
- `POST /transaction/sms` always uses the user's oldest account.
- Summary endpoints (raw SQL) return sums as strings (`"659.70"`), as Postgres returns `numeric`; entity fields (`amount`, `balance`) are numbers.
- There are no migrations, so the hosted DB's schema only changes when the app runs once with `DB_SYNCHRONIZE=true`, which can drop or alter columns. Migrations would be safer once it holds real data.
