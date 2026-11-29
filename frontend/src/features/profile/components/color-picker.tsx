import { DENTIST_COLORS, swatchRing } from "@/features/users/lib/roles";
import { cn } from "@/utils/cn";

interface ColorPickerProps {
  id?: string;
  value?: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  /** Colours that can't be chosen, e.g. ones another dentist already uses. */
  disabledColors?: string[];
}

// A radio group of calendar-colour swatches. Uniqueness across the clinic is
// enforced by the API; a taken colour comes back as a conflict on save.
export function ColorPicker({
  id,
  value,
  onChange,
  disabled,
  disabledColors = [],
}: ColorPickerProps) {
  const current = value?.toUpperCase();
  const taken = new Set(disabledColors.map((c) => c.toUpperCase()));
  // Keep a colour the API returned even if it is outside the standard palette.
  const options =
    current && !DENTIST_COLORS.some((c) => c === current)
      ? [value as string, ...DENTIST_COLORS]
      : [...DENTIST_COLORS];

  return (
    <div
      id={id}
      role="radiogroup"
      aria-label="Calendar colour"
      className="flex flex-wrap gap-2.5"
    >
      {options.map((color) => {
        const selected = color.toUpperCase() === current;
        const unavailable = taken.has(color.toUpperCase()) && !selected;
        return (
          <button
            key={color}
            type="button"
            role="radio"
            aria-checked={selected}
            aria-label={unavailable ? `${color} (already in use)` : color}
            disabled={disabled || unavailable}
            onClick={() => onChange(color)}
            style={{
              backgroundColor: color,
              ...(selected ? swatchRing(color) : {}),
            }}
            className={cn(
              "size-7 rounded-full outline-none transition-[transform,box-shadow] duration-150 ease-apple active:scale-90 disabled:opacity-40",
              "focus-visible:shadow-[0_0_0_0.4375rem_hsl(var(--color-primary-h)_var(--color-primary-s)_var(--color-primary-l)/0.35)]",
            )}
          />
        );
      })}
    </div>
  );
}
