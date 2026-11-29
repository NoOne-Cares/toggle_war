const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 100;

export interface PaginationOptions {
  page: number;
  limit: number;
}

export interface PaginationMeta extends PaginationOptions {
  total: number;
  totalPages: number;
}

function parsePositiveInt(value: unknown, fallback: number): number {
  if (typeof value !== "string") return fallback;
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

// Shared query parsing for every paginated list endpoint (except dedicated
// "today"/unpaginated views, which don't call this) — `?page=` and `?limit=`,
// both optional, limit capped at MAX_LIMIT regardless of what's asked for.
export function parsePaginationQuery(query: Record<string, unknown>): PaginationOptions {
  const limit = Math.min(parsePositiveInt(query.limit, DEFAULT_LIMIT), MAX_LIMIT);
  return { page: parsePositiveInt(query.page, 1), limit };
}

export function toSkipTake({ page, limit }: PaginationOptions): { skip: number; take: number } {
  return { skip: (page - 1) * limit, take: limit };
}

export function paginationMeta(options: PaginationOptions, total: number): PaginationMeta {
  return { ...options, total, totalPages: Math.max(1, Math.ceil(total / options.limit)) };
}
