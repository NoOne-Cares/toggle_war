import { detectPii } from "./pii.ts";

const MAX_KEYS = 200;
export type Category = "passed" | "removed" | "blocked";

/**
 * Counters for the report page. Only field names and reasons are kept, never
 * the values that were removed.
 */
export class Stats {
  readonly startedAt = new Date();
  private readonly counts = new Map<string, number>();

  add(category: Category, name: string, by = 1): void {
    // Names come from the client, so they are screened, shortened and capped.
    const safe = detectPii(name) ? "(redacted name)" : name.slice(0, 80);
    let key = `${category}\t${safe}`;
    if (!this.counts.has(key) && this.counts.size >= MAX_KEYS) key = `${category}\t(other)`;
    this.counts.set(key, (this.counts.get(key) ?? 0) + by);
  }

  rows(): { category: string; name: string; count: number }[] {
    return [...this.counts]
      .map(([key, count]) => {
        const [category = "", name = ""] = key.split("\t");
        return { category, name, count };
      })
      .sort((a, b) => a.category.localeCompare(b.category) || b.count - a.count);
  }
}
