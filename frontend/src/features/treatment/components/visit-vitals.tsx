import { HeartPulse } from "lucide-react";

import { RowIcon } from "@/features/treatment/components/inset-group";
import type { EncounterVitals } from "@/features/treatment/api/treatment-api";
import { readingsOf } from "@/features/treatment/lib/intake";

const VITALS_COLOR = "var(--color-error)";

/**
 * A visit's vitals as one row of a records group: each reading with its unit and a
 * small label beneath. Renders nothing when the visit has no vitals.
 */
export function VitalsRow({
  vitals,
  onEdit,
}: {
  vitals: Partial<EncounterVitals> | null | undefined;
  /** Makes the row a button that opens the vitals dialog. */
  onEdit?: () => void;
}) {
  const readings = readingsOf(vitals);
  if (readings.length === 0) return null;

  const content = (
    <>
      <RowIcon color={VITALS_COLOR}>
        <HeartPulse />
      </RowIcon>
      <dl className="flex min-w-0 flex-1 flex-wrap gap-x-4 gap-y-1.5">
        {readings.map((r) => (
          // The value reads first; the label sits beneath it.
          <div key={r.key} className="flex min-w-0 flex-col-reverse">
            <dt className="text-2xs leading-tight text-contrast-medium">{r.label}</dt>
            <dd className="text-sm leading-tight font-semibold tabular-nums text-contrast-higher">
              {r.value}
              <span className="ml-0.5 text-2xs font-normal text-contrast-medium">{r.unit}</span>
            </dd>
          </div>
        ))}
      </dl>
    </>
  );

  return (
    <li className="relative">
      {onEdit ? (
        <button
          type="button"
          onClick={onEdit}
          aria-label="Edit vitals"
          className="flex w-full items-center gap-3 px-3 py-2.5 text-left outline-none transition-[background-color] duration-100 ease-apple hover:bg-contrast-higher/[0.03] focus-visible:bg-contrast-higher/[0.05] active:bg-contrast-higher/[0.07]"
        >
          {content}
          <span aria-hidden className="text-contrast-low">
            ›
          </span>
        </button>
      ) : (
        <div className="flex w-full items-center gap-3 px-3 py-2.5">{content}</div>
      )}
    </li>
  );
}
