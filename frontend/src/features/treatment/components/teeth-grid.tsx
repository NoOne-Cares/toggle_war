import { CatalogField } from "@/features/treatment/components/catalog-field";
import { KIND_META, type Option } from "@/features/treatment/lib/catalog";
import { toothLabel } from "@/features/treatment/lib/dentition";
import { emptyEntry, type ToothEntry } from "@/features/treatment/lib/work";
import { cn } from "@/utils/cn";

interface Props {
  /** The selected teeth, in the order the header lists them. */
  teeth: number[];
  entries: Record<number, ToothEntry>;
  /** Changes one tooth's line. */
  onChange: (tooth: number, patch: Partial<ToothEntry>) => void;
  /** Changes every tooth's line at once. */
  onChangeAll: (patch: Partial<ToothEntry>) => void;
  /** Teeth drawn as missing, marked so a pontic reads as one. */
  ghosts: Set<number>;
  disabled?: boolean;
}

const COLUMNS = ["finding", "diagnosis", "treatment"] as const;
type Column = (typeof COLUMNS)[number];

const PLACEHOLDER: Record<Column, string> = {
  finding: "Add finding",
  diagnosis: "Add diagnosis",
  treatment: "Add treatment",
};

// Wide panel: a table, one row per tooth, a column per kind of record. Narrow panel
// or phone: the same rows as cards, each record labelled. Container queries follow the
// panel's own width, which the doctor can drag, not the window's. (The theme's named
// container sizes are page widths, so the breakpoint is spelled out.)
const ROW = "@min-[30rem]:grid @min-[30rem]:grid-cols-[3.25rem_repeat(3,minmax(0,1fr))] @min-[30rem]:items-start @min-[30rem]:gap-1.5";

/**
 * Several teeth, each with its own finding, diagnosis and treatment. The first row sets
 * a column for every tooth at once; any cell can then be changed on its own.
 */
export function TeethGrid({ teeth, entries, onChange, onChangeAll, ghosts, disabled }: Props) {
  const entry = (t: number) => entries[t] ?? emptyEntry();

  return (
    <div className="@container">
      <div className="overflow-hidden rounded-xl bg-bg-light shadow-[0_0_0_0.0625rem_var(--color-border),var(--shadow-xs)] dark:bg-contrast-higher/[0.05] dark:shadow-none">
        {/* Column captions, only while it's a table. */}
        <div
          aria-hidden
          className={cn(ROW, "hidden border-b border-border px-2 py-2 @min-[30rem]:grid")}
        >
          <span className="px-1 text-2xs font-semibold tracking-[0.04em] text-contrast-medium uppercase">
            Tooth
          </span>
          {COLUMNS.map((c) => (
            <span
              key={c}
              className="flex items-center gap-1.5 px-2 text-2xs font-semibold tracking-[0.04em] text-contrast-medium uppercase"
            >
              <span className="size-1.5 rounded-full" style={{ backgroundColor: KIND_META[c].color }} />
              {KIND_META[c].label}
            </span>
          ))}
        </div>

        {/* Every tooth at once. Picking here fills the column; each tooth can differ after. */}
        <div
          role="group"
          aria-label="All selected teeth"
          className={cn(ROW, "bg-contrast-higher/[0.025] px-2 py-2")}
        >
          <ToothCell label="All" hint={`${teeth.length} teeth`} />
          {COLUMNS.map((c) => (
            <Cell key={c} column={c}>
              <CatalogField
                kind={c}
                step={0}
                question={`Set for all ${teeth.length}`}
                value={null}
                onChange={(o: Option | null) => o && onChangeAll({ [c]: o })}
                disabled={disabled}
                scope="teeth"
                variant="cell"
                target="all teeth"
              />
            </Cell>
          ))}
        </div>

        <ul aria-label="Teeth">
          {teeth.map((t) => {
            const e = entry(t);
            return (
              <li
                key={t}
                role="group"
                aria-label={`Tooth ${toothLabel(t)}`}
                className={cn(
                  ROW,
                  "border-t border-border px-2 py-2 animate-in fade-in-0 duration-200",
                )}
              >
                <ToothCell label={toothLabel(t)} missing={ghosts.has(t)} />
                {COLUMNS.map((c) => (
                  <Cell key={c} column={c}>
                    <CatalogField
                      kind={c}
                      step={0}
                      question={PLACEHOLDER[c]}
                      value={e[c]}
                      onChange={(o) =>
                        onChange(t, { [c]: o })
                      }
                      disabled={disabled}
                      scope="teeth"
                      variant="cell"
                      target={`tooth ${toothLabel(t)}`}
                    />
                  </Cell>
                ))}
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}

function ToothCell({ label, hint, missing }: { label: string; hint?: string; missing?: boolean }) {
  return (
    <div className="flex items-center gap-2 pb-1.5 @min-[30rem]:h-9 @min-[30rem]:pb-0">
      <span
        className={cn(
          "grid h-7 min-w-9 place-items-center rounded-lg px-1.5 text-xs font-semibold tabular-nums",
          label === "All"
            ? "bg-primary/12 text-primary-dark dark:text-primary-lighter"
            : missing
              ? "border border-dashed border-contrast-low text-contrast-medium"
              : "bg-contrast-higher/[0.07]",
        )}
        title={missing ? "Missing tooth" : undefined}
      >
        {label}
      </span>
      {/* On a card, the row says what it is; the table's captions do that when wide. */}
      <span className="text-xs text-contrast-medium @min-[30rem]:hidden">
        {hint ?? (missing ? "Missing" : null)}
      </span>
    </div>
  );
}

/** One record in a row: labelled on a card, bare under the table's caption. */
function Cell({ column, children }: { column: Column; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[5.5rem_minmax(0,1fr)] items-start gap-x-2 py-0.5 @min-[30rem]:block @min-[30rem]:py-0">
      <span className="flex h-9 items-center gap-1.5 text-xs text-contrast-medium @min-[30rem]:hidden">
        <span
          aria-hidden
          className="size-1.5 rounded-full"
          style={{ backgroundColor: KIND_META[column].color }}
        />
        {KIND_META[column].label}
      </span>
      <div className="min-w-0 space-y-1">{children}</div>
    </div>
  );
}
