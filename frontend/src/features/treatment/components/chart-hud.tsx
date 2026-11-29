import { DONE_COLOR, KIND_META } from "@/features/treatment/lib/catalog";
import type { PlanItem } from "@/features/treatment/lib/types";
import {
  QUADRANT_LABEL,
  bitingSurfaceOf,
  quadrantOf,
  surfaceLabel,
  toothLabel,
  toothName,
  type SurfaceId,
} from "@/features/treatment/lib/dentition";
import { cn } from "@/utils/cn";

interface Props {
  selected: number | null;
  focus: SurfaceId | null;
  onFocus: (surface: SurfaceId | null) => void;
  /** Several teeth (or a region) are being picked: what taps do, and the way out. */
  picking?: { hint: string; onDone: () => void } | null;
  /** Work on a quadrant, an arch or the whole mouth. It marks no tooth, so it's listed over the chart. */
  regionWork?: PlanItem[];
}


// Floating chrome over the canvas. Translucent, so the teeth stay the subject.
const GLASS = "material pointer-events-auto";

const LEGEND = [
  { label: "Finding", color: KIND_META.finding.color },
  { label: "Diagnosis", color: KIND_META.diagnosis.color },
  { label: "Planned", color: KIND_META.treatment.color },
  { label: "Done", color: DONE_COLOR },
];

export function ChartHud({
  selected,
  focus,
  onFocus,
  picking,
}: Props) {
  const views: { surface: SurfaceId | null; label: string }[] = selected
    ? [
        { surface: "buccal", label: surfaceLabel("buccal", selected) },
        { surface: "lingual", label: surfaceLabel("lingual", selected) },
        { surface: "mesial", label: "Mesial" },
        { surface: "distal", label: "Distal" },
        {
          surface: "occlusal",
          label:
            bitingSurfaceOf(selected) === "incisal" ? "Incisal" : "Occlusal",
        },
      ]
    : [];

  return (
    <div className="pointer-events-none absolute inset-0 flex flex-col justify-between p-2 pt-12 md:p-3 md:pt-14">
      <div className="flex flex-col gap-2">
        <div className="flex items-start justify-between gap-2">
          {/* Back to all teeth is the chart's back button (and Esc); the spacer keeps the tooth's name on the right. */}
          {selected ? (
            <span aria-hidden />
          ) : (
            <p className="px-2 pt-1 text-xs font-medium text-contrast-medium">
              Patient's right
            </p>
          )}

          {selected ? (
            <div
              className={cn(
                GLASS,
                "px-2.5 py-1 text-right animate-in fade-in-0 duration-300 md:px-3.5 md:py-1.5",
              )}
            >
              <p className="text-xs leading-tight font-semibold tabular-nums md:text-sm">
                Tooth {toothLabel(selected)}
              </p>
              <p className="text-2xs leading-tight text-contrast-medium md:text-xs">
                {QUADRANT_LABEL[quadrantOf(selected)]} · {toothName(selected)}
              </p>
            </div>
          ) : (
            <p className="px-2 pt-1 text-xs font-medium text-contrast-medium">
              Patient's left
            </p>
          )}
        </div>
      </div>

      <div className="flex flex-col items-center gap-2">
        {selected ? (
          <>
            <div
              role="group"
              aria-label="View the tooth from"
              className={cn(
                GLASS,
                "flex gap-0.5 p-0.5 animate-in fade-in-0 slide-in-from-bottom-2 duration-300",
              )}
            >
              {views.map((v) => (
                <button
                  key={v.label}
                  type="button"
                  aria-pressed={focus === v.surface}
                  onClick={() => onFocus(v.surface)}
                  className={cn(
                    "h-7 rounded-lg px-2 text-2xs font-medium transition-[background-color,transform] duration-150 ease-apple active:scale-[0.95] md:h-9 md:px-3 md:text-xs",
                    focus === v.surface
                      ? "bg-contrast-higher/[0.12]"
                      : "hover:bg-contrast-higher/[0.06]",
                  )}
                >
                  {v.label}
                </button>
              ))}
            </div>
          </>
        ) : picking ? (
          // Picking replaces the legend: what a tap does now, and the way back out.
          <div
            role="status"
            className={cn(
              GLASS,
              "flex items-center gap-2 py-1 pr-1 pl-3.5 animate-in fade-in-0 slide-in-from-bottom-2 duration-300 [animation-timing-function:var(--ease-apple)]",
            )}
          >
            <p className="text-xs text-contrast-high">{picking.hint}</p>
            <button
              type="button"
              onClick={picking.onDone}
              className="h-7 rounded-full bg-primary px-3 text-xs font-semibold text-white outline-none transition-[transform,background-color] duration-100 ease-apple hover:bg-primary-dark focus-visible:ring-2 focus-visible:ring-primary/50 active:scale-95 md:h-8"
            >
              Done selecting
            </button>
          </div>
        ) : (
          <ul
            className={cn(
              GLASS,
              "flex items-center gap-2.5 px-2.5 py-1 md:gap-3.5 md:px-3.5 md:py-1.5",
            )}
          >
            {LEGEND.map((l) => (
              <li
                key={l.label}
                className="flex items-center gap-1 text-2xs text-contrast-medium md:gap-1.5 md:text-xs"
              >
                <span
                  aria-hidden
                  className="size-2 rounded-full"
                  style={{ backgroundColor: l.color }}
                />
                {l.label}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
