import { cn } from "@/utils/cn";
import { MockupCard } from "@/features/landing/components/mockups/mockup-card";

// FDI order as seen facing the patient: upper right 18→11, upper left 21→28,
// lower right 48→41, lower left 31→38.
const UPPER = [18, 17, 16, 15, 14, 13, 12, 11, 21, 22, 23, 24, 25, 26, 27, 28];
const LOWER = [48, 47, 46, 45, 44, 43, 42, 41, 31, 32, 33, 34, 35, 36, 37, 38];

const MARKS: Record<number, "done" | "planned" | "finding"> = {
  46: "done",
  21: "planned",
  36: "finding",
  17: "done",
  25: "finding",
};

const MARK_STYLE = {
  done: "bg-emerald-500/25 text-emerald-800 dark:text-emerald-200",
  planned: "bg-sky-500/25 text-sky-800 dark:text-sky-200",
  finding: "bg-rose-500/25 text-rose-800 dark:text-rose-200",
};

function Row({ teeth }: { teeth: number[] }) {
  return (
    <div className="grid grid-cols-16 gap-0.5">
      {teeth.map((t) => (
        <span
          key={t}
          className={cn(
            "grid aspect-[3/4] place-items-center rounded-sm bg-(--lp-card) font-mono text-xs tabular-nums",
            MARKS[t] ? MARK_STYLE[MARKS[t]] : "text-(--lp-muted)",
            t === 36 && "ring-2 ring-rose-500",
          )}
        >
          {t}
        </span>
      ))}
    </div>
  );
}

export function ToothChartCard({ className }: { className?: string }) {
  return (
    <MockupCard
      className={className}
      label="Sample dental chart with FDI numbered teeth and the history for tooth 36"
      title="Chart · Meera Pillai"
      meta="Permanent"
    >
      <div className="flex flex-col gap-1">
        <Row teeth={UPPER} />
        <Row teeth={LOWER} />
      </div>
      <div className="mt-4 rounded-md bg-(--lp-card) p-3">
        <p className="text-xs font-semibold">Tooth 36 history</p>
        <ol className="mt-2 flex flex-col gap-1 text-xs text-(--lp-muted)">
          <li>
            <span className="font-mono tabular-nums">14 Oct</span> · Deep caries, occlusal
          </li>
          <li>
            <span className="font-mono tabular-nums">14 Oct</span> · Diagnosed irreversible pulpitis
          </li>
          <li>
            <span className="font-mono tabular-nums">14 Oct</span> · Root canal planned, phase 2
          </li>
        </ol>
      </div>
    </MockupCard>
  );
}
