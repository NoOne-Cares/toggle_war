import { cn } from "@/utils/cn";

/** An amount in rupees, typed as digits: the ₹ sign sits in the field, the number right-aligned. */
export function MoneyInput({
  id,
  value,
  onChange,
  invalid,
  disabled,
}: {
  id: string;
  value: string;
  onChange: (value: string) => void;
  invalid?: boolean;
  disabled?: boolean;
}) {
  return (
    <div
      className={cn(
        "flex h-9 items-center gap-1 rounded-lg bg-contrast-higher/[0.05] px-2.5 text-sm transition-[box-shadow] duration-150 ease-apple focus-within:shadow-[0_0_0_0.125rem_hsl(var(--color-primary-h)_var(--color-primary-s)_var(--color-primary-l)/0.45)]",
        invalid && "shadow-[0_0_0_0.0625rem_var(--color-error)]",
      )}
    >
      <span aria-hidden className="text-contrast-medium">
        ₹
      </span>
      <input
        id={id}
        inputMode="decimal"
        autoComplete="off"
        placeholder="0"
        value={value}
        disabled={disabled}
        aria-invalid={invalid || undefined}
        className="w-20 bg-transparent text-right font-medium tabular-nums outline-none placeholder:text-contrast-low disabled:opacity-60"
        onChange={(e) => onChange(e.target.value.replace(/[^\d.]/g, ""))}
      />
    </div>
  );
}
