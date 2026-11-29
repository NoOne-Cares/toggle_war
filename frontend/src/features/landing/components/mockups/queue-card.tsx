import { ArrowsDownUpIcon } from "@phosphor-icons/react";

import { cn } from "@/utils/cn";
import { MockupCard } from "@/features/landing/components/mockups/mockup-card";

const ROWS = [
  { time: "09:40", name: "Farhan Qureshi", what: "Root canal, 46", status: "Completed" },
  { time: "10:25", name: "Meera Pillai", what: "Scaling", status: "In chair" },
  { time: "10:52", name: "Joseph D'Souza", what: "Crown prep, 21", status: "Checked in" },
  { time: "11:14", name: "Kavya Reddy", what: "Consultation", status: "Confirmed" },
] as const;

const STATUS_STYLE: Record<(typeof ROWS)[number]["status"], string> = {
  Completed: "bg-(--lp-card) text-(--lp-muted)",
  "In chair": "bg-sky-500/15 text-sky-700 dark:text-sky-300",
  "Checked in": "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
  Confirmed: "bg-(--lp-card) text-(--lp-fg)",
};

export function QueueCard({ className }: { className?: string }) {
  return (
    <MockupCard
      className={className}
      label="Sample of the front desk queue, showing four visits and a note that the queue moved 12 minutes later"
      title="Today · Dr. Ananya Rao"
      meta="Tue, 14 Oct"
    >
      <ul className="flex flex-col gap-2">
        {ROWS.map((row) => (
          <li
            key={row.time}
            className="flex items-center gap-3 rounded-md bg-(--lp-card) px-3 py-2"
          >
            <span className="w-12 shrink-0 font-mono text-xs tabular-nums text-(--lp-muted)">
              {row.time}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-medium">{row.name}</span>
              <span className="block truncate text-xs text-(--lp-muted)">{row.what}</span>
            </span>
            <span
              className={cn(
                "shrink-0 rounded-full px-2 py-0.5 text-xs font-medium",
                STATUS_STYLE[row.status],
              )}
            >
              {row.status}
            </span>
          </li>
        ))}
      </ul>
      <p className="mt-3 flex items-center gap-2 rounded-md bg-amber-500/15 px-3 py-2 text-xs text-amber-800 dark:text-amber-200">
        <ArrowsDownUpIcon weight="bold" className="size-4 shrink-0" />
        Scaling ran 12 min over. Two later visits moved.
      </p>
    </MockupCard>
  );
}
