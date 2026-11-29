import { api } from "@/lib/axios";

/** `meta` on the paginated list endpoints (GET /patients, GET /appointments). */
export type PageMeta = {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
};

export type Page<T> = { data: T[]; meta: PageMeta };

/** The largest `limit` the API accepts; anything above is capped to it. */
export const MAX_PAGE_SIZE = 100;

/**
 * Every row of a paginated list, fetched page by page. For views that must show
 * a whole window at once (a calendar week or month), where a first page alone
 * would silently drop rows.
 */
export async function fetchAllPages<T>(
  url: string,
  params: Record<string, string | number | undefined>,
): Promise<T[]> {
  const rows: T[] = [];
  for (let page = 1; ; page++) {
    const { data } = await api.get<Page<T>>(url, {
      params: { ...params, page, limit: MAX_PAGE_SIZE },
    });
    rows.push(...data.data);
    if (page >= data.meta.totalPages || data.data.length === 0) return rows;
  }
}
