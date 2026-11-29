import { Prisma } from "@/generated/tenant-client";

// Shared by every module's analytics aggregates. Calendar dates follow the
// convention in appointment.util.ts: a Date whose own UTC Y-M-D is the
// local calendar date. Bucket labels are the "YYYY-MM-DD" of the bucket's
// first local day (weeks start Monday, matching Postgres date_trunc).

export type Granularity = "day" | "week" | "month";

// UTC instants, half-open: [from, to).
export interface DateRange {
  from: Date;
  to: Date;
}

export interface BucketedRange extends DateRange {
  granularity: Granularity;
  timezone: string;
}

export function uuidParam(id: string): Prisma.Sql {
  return Prisma.sql`${id}::uuid`;
}

// Explicit ISO + cast so the comparison never depends on the DB session timezone.
export function instantParam(instant: Date): Prisma.Sql {
  return Prisma.sql`${instant.toISOString()}::timestamptz`;
}

// `column` must be a trusted identifier from the calling service, never user input.
// `naiveUtc` is for legacy `timestamp without time zone` columns that hold UTC
// wall-clock values (patients.created_at, appointments.created_at).
export function asInstantSql(column: string, naiveUtc = false): Prisma.Sql {
  return naiveUtc ? Prisma.sql`(${Prisma.raw(column)} AT TIME ZONE 'UTC')` : Prisma.raw(column);
}

export function inRangeSql(column: string, range: DateRange, naiveUtc = false): Prisma.Sql {
  const col = asInstantSql(column, naiveUtc);
  return Prisma.sql`${col} >= ${instantParam(range.from)} AND ${col} < ${instantParam(range.to)}`;
}

// Always GROUP BY the ordinal position of this expression, not the expression
// itself: its bind parameters make Postgres treat two copies as different.
export function bucketSql(column: string, granularity: Granularity, timezone: string, naiveUtc = false): Prisma.Sql {
  const local = Prisma.sql`(${asInstantSql(column, naiveUtc)} AT TIME ZONE ${timezone})`;
  return Prisma.sql`to_char(date_trunc(${granularity}, ${local}), 'YYYY-MM-DD')`;
}

export function calendarKey(calendarDate: Date): string {
  return calendarDate.toISOString().slice(0, 10);
}

export function addCalendarDays(calendarDate: Date, days: number): Date {
  return new Date(Date.UTC(calendarDate.getUTCFullYear(), calendarDate.getUTCMonth(), calendarDate.getUTCDate() + days));
}

export function calendarDaysBetween(from: Date, to: Date): number {
  return Math.round((to.getTime() - from.getTime()) / 86_400_000);
}

function bucketStart(calendarDate: Date, granularity: Granularity): Date {
  switch (granularity) {
    case "day":
      return calendarDate;
    case "week": {
      const weekday = calendarDate.getUTCDay();
      return addCalendarDays(calendarDate, weekday === 0 ? -6 : 1 - weekday);
    }
    case "month":
      return new Date(Date.UTC(calendarDate.getUTCFullYear(), calendarDate.getUTCMonth(), 1));
  }
}

function nextBucket(start: Date, granularity: Granularity): Date {
  switch (granularity) {
    case "day":
      return addCalendarDays(start, 1);
    case "week":
      return addCalendarDays(start, 7);
    case "month":
      return new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 1));
  }
}

// Every bucket label touching the inclusive calendar range [fromDate, toDate].
export function bucketKeys(fromDate: Date, toDate: Date, granularity: Granularity): string[] {
  const keys: string[] = [];
  for (let cursor = bucketStart(fromDate, granularity); cursor <= toDate; cursor = nextBucket(cursor, granularity)) {
    keys.push(calendarKey(cursor));
  }
  return keys;
}
