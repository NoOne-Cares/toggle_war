import { motion, useReducedMotion } from "framer-motion";
import { ClipboardList, ImageIcon } from "lucide-react";

import TeethIcon from "@/assets/icons/teeth-treatment-page.svg?react";
import { SCOPES, type WorkScope } from "@/features/treatment/lib/scope";

import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/utils/cn";

/** The panel's three views: what's recorded, adding to the chart, and the patient's images. */
export type PanelTab = "records" | "teeth" | "images";

const TABS: { value: PanelTab; label: string; icon: React.ReactNode }[] = [
  { value: "records", label: "Records", icon: <ClipboardList /> },
  { value: "teeth", label: "Teeth", icon: <TeethIcon /> },
  { value: "images", label: "Images", icon: <ImageIcon /> },
];

/**
 * Records · Teeth · Images, as a segmented control across the top of the panel. The
 * raised thumb slides between segments on a critically damped spring, so a quick
 * second tap redirects it mid-flight instead of waiting for the first slide to finish.
 */
export function PanelTabs({
  value,
  onChange,
}: {
  value: PanelTab;
  onChange: (tab: PanelTab) => void;
}) {
  const reduce = useReducedMotion();
  return (
    <div
      role="tablist"
      aria-label="Visit panel"
      className="flex h-9 w-full rounded-[0.625rem] bg-contrast-higher/[0.06] p-0.5"
    >
      {TABS.map((tab) => {
        const active = tab.value === value;
        return (
          <button
            key={tab.value}
            type="button"
            role="tab"
            aria-selected={active}
            // Feedback on the press, not the release.
            onPointerDown={(e) => {
              if (e.button === 0 && !active) onChange(tab.value);
            }}
            // Keyboard and assistive tech still get a click.
            onClick={() => !active && onChange(tab.value)}
            className={cn(
              "relative flex min-w-0 flex-1 items-center justify-center gap-1.5 rounded-lg px-2 text-[0.8125rem] font-medium tracking-[-0.006em] outline-none",
              "transition-colors duration-150 ease-apple",
              "focus-visible:shadow-[0_0_0_0.1875rem_hsl(var(--color-primary-h)_var(--color-primary-s)_var(--color-primary-l)/0.4)]",
              "[&_svg]:size-4 [&_svg]:shrink-0",
              active ? "text-contrast-higher" : "text-contrast-medium hover:text-contrast-higher",
            )}
          >
            {active ? (
              <motion.span
                layoutId="panel-tab"
                aria-hidden
                className="absolute inset-0 rounded-lg bg-bg-light shadow-[0_0_0_0.0625rem_var(--color-border),0_0.0625rem_0.1875rem_hsl(0_0%_0%/0.1)] dark:bg-contrast-higher/[0.16] dark:shadow-none"
                transition={reduce ? { duration: 0 } : { type: "spring", bounce: 0, duration: 0.35 }}
              />
            ) : null}
            <span aria-hidden className="relative max-[22rem]:hidden">
              {tab.icon}
            </span>
            <span className="relative truncate">{tab.label}</span>
          </button>
        );
      })}
    </div>
  );
}

/** What the work applies to: one tooth, several, a quadrant, an arch or the whole mouth. */
export function ScopeSelect({
  value,
  onChange,
  disabled,
}: {
  value: WorkScope;
  onChange: (scope: WorkScope) => void;
  disabled?: boolean;
}) {
  return (
    <Select value={value} onValueChange={(v) => onChange(v as WorkScope)} disabled={disabled}>
      <SelectTrigger aria-label="Record for" className="h-9 w-full text-sm">
        <SelectValue />
      </SelectTrigger>
      <SelectContent position="popper" align="start">
        {SCOPES.map((s) => (
          <SelectItem key={s.value} value={s.value}>
            {s.label}
          </SelectItem>
        ))}
        {value === "arch" ? <SelectItem value="arch">Arch</SelectItem> : null}
      </SelectContent>
    </Select>
  );
}
