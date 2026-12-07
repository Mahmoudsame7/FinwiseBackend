# Time zones: how UTC instants and Cairo dates fetch a period

The rules are in [FEATURES.md §11](FEATURES.md#11-time-zones). This page follows a single request from start to finish. Every value below was computed by Postgres.

## The short version

- **Stored times are instants.** `transactionTime` is `timestamptz`: Postgres keeps it in UTC, the API requires `Z` or an offset when it is written, and returns it in UTC (`…Z`). The app shows it in the phone's time zone.
- **Periods are Cairo calendar days.** "Today", "this week", "this month" only make sense in a time zone, and the backend always uses `Africa/Cairo`, never the server's default.
- **Cairo only decides where the boundaries are.** The filter itself compares UTC with UTC.

The code lives in [src/Utilities/Helpers/HelperFunctions.ts](../src/Utilities/Helpers/HelperFunctions.ts):

| Helper | What it is |
|---|---|
| `CAIRO_TODAY` | SQL for today's date in Cairo: `(NOW() AT TIME ZONE 'Africa/Cairo')::date` |
| `CAIRO_RANGES` | `today`, `last7Days`, `thisMonth`, `thisYear` as `{ start, end }` Cairo dates (`start` inclusive, `end` exclusive) |
| `cairoDayStart(date)` | SQL for the UTC instant at which a Cairo date begins |
| `getPeriodDates(period)` | Range for `GET /transaction/period` (`daily` / `weekly` / `monthly` / `yearly`; `all` has no range) |

## Worked example: `period=daily` just after midnight

A user in Cairo opens the app at **01:15 on Dec 7** (Cairo time) and requests:

```
GET /transaction/period?period=daily
```

On the server, the clock reads `2026-12-06T23:15:00Z`. In UTC it is still Dec 6, so we have to say which "today" we mean.

### Step 1: today's date in Cairo (`CAIRO_TODAY`)

```sql
NOW()                                      → 2026-12-06 23:15:00+00   -- the instant, in UTC
NOW() AT TIME ZONE 'Africa/Cairo'          → 2026-12-07 01:15:00      -- what a Cairo wall clock shows
(NOW() AT TIME ZONE 'Africa/Cairo')::date  → 2026-12-07               -- today in Cairo
```

### Step 2: the days of the period (`CAIRO_RANGES.today`)

`daily` is Dec 7 up to, but not including, Dec 8:

```
start = 2026-12-07
end   = 2026-12-08   (exclusive)
```

These are calendar dates, not instants yet.

### Step 3: back to UTC instants (`cairoDayStart`)

```sql
'2026-12-07'::timestamp AT TIME ZONE 'Africa/Cairo'  → 2026-12-06 22:00:00+00
'2026-12-08'::timestamp AT TIME ZONE 'Africa/Cairo'  → 2026-12-07 22:00:00+00
```

Midnight in Cairo is 22:00 UTC the day before, because Cairo is UTC+2 in winter.

> **`AT TIME ZONE` works in both directions, depending on its input:**
> - an **instant** (`timestamptz`) in → the **Cairo wall-clock time** out (step 1)
> - a **wall-clock time** (`timestamp`) in → the **instant** out (step 3)

### Step 4: the filter compares UTC with UTC

```sql
WHERE "transactionTime" >= '2026-12-06 22:00:00+00'
  AND "transactionTime" <  '2026-12-07 22:00:00+00'
```

| Stored (UTC) | Cairo wall clock | In "today"? |
|---|---|---|
| A `2026-12-06T21:30Z` | Dec 6, 23:30 | ❌ yesterday in Cairo |
| B `2026-12-06T22:10Z` | **Dec 7, 00:10** | ✅ still Dec 6 in UTC, but Dec 7 in Cairo |
| C `2026-12-07T09:00Z` | Dec 7, 11:00 | ✅ |
| D `2026-12-07T22:30Z` | Dec 8, 00:30 | ❌ tomorrow in Cairo |

The column is compared as it is stored; no row gets converted. That's why Postgres can use the `IDX_transactions_account_time` index (`accountId`, `transactionTime`). Writing the filter as `("transactionTime" AT TIME ZONE 'Africa/Cairo')::date = …` gives the same rows, but forces a conversion on every row and the index can't be used.

### Step 5: the response

B comes back as:

```json
"transactionTime": "2026-12-06T22:10:00.000Z"
```

The phone converts it to local time and shows **00:10, Dec 7**, which agrees with the list it appears in.

## What the old code did at the same moment

`getPeriodDates` used to call `new Date().setHours(0, 0, 0, 0)`, which uses the **Node server's** time zone: UTC on Vercel. At 01:15 Cairo time that gave:

```
2026-12-06T00:00Z → 2026-12-07T00:00Z
```

That is Dec 6 in UTC, so "today" was really **yesterday** for Cairo users: it included A (23:30 on Dec 6 in Cairo). The window was wrong from 00:00 to 02:00 Cairo time (00:00 to 03:00 in summer). The summaries had the same bug through `CURRENT_DATE`, which follows the DB server's time zone (UTC on Neon).

## Longer periods

The same steps, with a different range:

| Period | Cairo days | Bounds sent to the filter (UTC) |
|---|---|---|
| `daily` | Dec 7 | `2026-12-06 22:00Z` → `2026-12-07 22:00Z` |
| `weekly` | Dec 1 … Dec 7 | `2026-11-30 22:00Z` → `2026-12-07 22:00Z` |
| `monthly` | Dec 1 … Dec 31 | `2026-11-30 22:00Z` → `2026-12-31 22:00Z` |
| `yearly` | Jan 1 … Dec 31, 2026 | `2025-12-31 22:00Z` → `2026-12-31 22:00Z` |
| `all` | — | no time filter |

The summary endpoints use the same idea for each bar. `week-summary`, for example, gives each day its own `[Cairo midnight, next Cairo midnight)` range.

## Daylight saving time

Egypt brought daylight saving time back in 2023. In summer Cairo is UTC+3, so a day starts at 21:00 UTC instead of 22:00:

```sql
'2026-07-15'::timestamp AT TIME ZONE 'Africa/Cairo'  → 2026-07-14 21:00:00+00
'2026-12-07'::timestamp AT TIME ZONE 'Africa/Cairo'  → 2026-12-06 22:00:00+00
```

Postgres works this out from the name `Africa/Cairo`. Never hard-code `+02:00` or "subtract 2 hours": that is wrong for half the year.

## Checklist for new date code

- [ ] "Today" comes from `CAIRO_TODAY`, not `CURRENT_DATE`, `NOW()::date` or `new Date()`.
- [ ] Ranges use `CAIRO_RANGES` (or `[cairoDayStart(d), cairoDayStart(d + 1))` per bucket), with an exclusive end.
- [ ] The filter compares the raw `transactionTime` column, so the index is used.
- [ ] Times coming in over the API carry `Z` or an offset (`CreateTransactionSchema` enforces this for `transactionTime`).
- [ ] Time zones are IANA names (`Africa/Cairo`), never fixed offsets.

When per-user time zones arrive (`users.timeZone`, see [FEATURES.md §11](FEATURES.md#11-time-zones)), the only change to this example is replacing `'Africa/Cairo'` with the user's zone.
