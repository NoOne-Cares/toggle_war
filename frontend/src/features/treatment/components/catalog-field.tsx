import { useMemo, useState } from "react";
import { Check, ChevronsUpDown, Plus, X } from "lucide-react";

import { useCatalogOptions } from "@/features/treatment/hooks/use-plan";
import { KIND_META, type Option } from "@/features/treatment/lib/catalog";
import { SCOPES, fitsScope, type WorkScope } from "@/features/treatment/lib/scope";
import type { ItemKind } from "@/features/treatment/lib/types";

import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/utils/cn";

interface Props {
  kind: Extract<ItemKind, "finding" | "diagnosis" | "treatment">;
  /** Its place in the finding → diagnosis → treatment sequence. */
  step: number;
  /** Shown until something is picked, e.g. "What do you see?". */
  question: string;
  value: Option | null;
  onChange: (option: Option | null) => void;
  disabled?: boolean;
  /** What the work applies to. Beyond one tooth, the options that suit it are offered first. */
  scope?: WorkScope;
  /**
   * row:  a full row of the Record list, with its step marker.
   * cell: a compact cell of the Teeth grid; clearing lives in the list.
   */
  variant?: "row" | "cell";
  /** Who the pick is for, in the accessible name: "Treatment for tooth 14: …". */
  target?: string;
}

/**
 * Pick from the clinic's catalog, or type something new. A typed value is saved as
 * free text on the record; the catalog stays as it is.
 */
export function CatalogField({
  kind,
  step,
  question,
  value,
  onChange,
  disabled,
  scope = "tooth",
  variant = "row",
  target,
}: Props) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const catalog = useCatalogOptions(kind);
  const meta = KIND_META[kind];

  // One tooth keeps the catalog's own order; a wider scope splits it into what suits it and the rest.
  const groups = useMemo(() => {
    if (scope === "tooth") return [{ heading: undefined, options: catalog.options }];
    const suits = catalog.options.filter((o) => fitsScope(o, scope));
    const rest = catalog.options.filter((o) => !fitsScope(o, scope));
    const name = SCOPES.find((s) => s.value === scope)?.label.toLowerCase();
    return suits.length
      ? [
          { heading: `Suits ${scope === "teeth" ? "several teeth" : `the ${name}`}`, options: suits },
          { heading: "Everything else", options: rest },
        ]
      : [{ heading: undefined, options: rest }];
  }, [catalog.options, scope]);

  const typed = search.trim();
  const exists = catalog.options.some((o) => o.label.toLowerCase() === typed.toLowerCase());

  const name = `${meta.label}${target ? ` for ${target}` : ""}`;

  const pick = (option: Option) => {
    onChange(option);
    setOpen(false);
    setSearch("");
  };

  return (
    <div className="relative flex items-center">
      <Popover
        open={open}
        onOpenChange={(next) => {
          setOpen(next);
          if (!next) setSearch("");
        }}
      >
        <PopoverTrigger asChild>
          {variant === "cell" ? (
            <button
              type="button"
              disabled={disabled}
              aria-label={`${name}: ${value?.label ?? "none"}`}
              title={value?.label}
              className={cn(
                "group flex h-9 w-full min-w-0 items-center gap-1.5 rounded-lg px-2 text-left text-sm outline-none",
                "transition-[background-color,transform] duration-100 ease-apple active:scale-[0.98]",
                "focus-visible:ring-2 focus-visible:ring-primary/50 disabled:cursor-not-allowed disabled:opacity-50",
                value
                  ? "bg-contrast-higher/[0.05] hover:bg-contrast-higher/[0.08]"
                  : "text-contrast-low hover:bg-contrast-higher/[0.04] hover:text-contrast-medium",
              )}
            >
              {/* The kind's colour marks a filled cell, the way it marks the tooth. */}
              {value ? (
                <span
                  aria-hidden
                  className="size-1.5 shrink-0 rounded-full"
                  style={{ backgroundColor: meta.color }}
                />
              ) : (
                <Plus aria-hidden className="size-3.5 shrink-0" />
              )}
              <span className={cn("min-w-0 flex-1 truncate", value && "font-medium text-contrast-higher")}>
                {value?.label ?? question}
              </span>
            </button>
          ) : (
          <button
            type="button"
            disabled={disabled}
            aria-label={`${name}: ${value?.label ?? "none"}`}
            className={cn(
              "group flex min-h-14 min-w-0 flex-1 items-center gap-3 px-3 py-2 text-left outline-none",
              // Feedback on press, not on release.
              "transition-[background-color] duration-100 ease-apple hover:bg-contrast-higher/[0.03] active:bg-contrast-higher/[0.07]",
              "focus-visible:bg-contrast-higher/[0.05] disabled:cursor-not-allowed disabled:opacity-50",
              value && "pr-11",
            )}
          >
            {/* The step marker fills in with the kind's colour once something is picked. */}
            <span
              aria-hidden
              className={cn(
                "grid size-7 shrink-0 place-items-center rounded-full text-xs font-semibold tabular-nums",
                "transition-[background-color,color,box-shadow,transform] duration-200 ease-apple group-active:scale-90",
                !value && "text-contrast-medium shadow-[inset_0_0_0_0.09375rem_var(--color-border)]",
              )}
              style={value ? { backgroundColor: meta.color, color: "white" } : undefined}
            >
              {value ? <Check className="size-3.5" strokeWidth={3} /> : step}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-2xs font-medium tracking-[0.02em] text-contrast-medium uppercase">
                {meta.label}
              </span>
              <span
                className={cn(
                  "block truncate text-sm leading-snug",
                  value ? "font-medium text-contrast-higher" : "text-contrast-low",
                )}
              >
                {value?.label ?? question}
              </span>
            </span>
            {value ? null : (
              <ChevronsUpDown aria-hidden className="size-4 shrink-0 text-contrast-low" />
            )}
          </button>
          )}
        </PopoverTrigger>
        <PopoverContent
          align="start"
          className="w-[var(--radix-popover-trigger-width)] min-w-64 overflow-hidden p-0"
        >
          <Command>
            <CommandInput
              placeholder={`Search or type a ${meta.label.toLowerCase()}…`}
              value={search}
              onValueChange={setSearch}
            />
            <CommandList className="max-h-72">
              {catalog.isLoading ? (
                <div className="flex justify-center py-6">
                  <Spinner />
                </div>
              ) : typed ? null : (
                <CommandEmpty>Nothing in the catalog yet. Type to add one.</CommandEmpty>
              )}
              {/* Both need forceMount: cmdk hides a group whose items all miss the search. */}
              {typed && !exists ? (
                <CommandGroup forceMount>
                  <CommandItem
                    forceMount
                    value={`__custom__${typed}`}
                    onSelect={() =>
                      pick({
                        id: `custom:${kind}:${typed}`,
                        label: typed,
                        scope: "surface",
                        custom: true,
                        defaultPrice: null,
                      })
                    }
                  >
                    <Plus className="size-4" />
                    Add “{typed}”
                  </CommandItem>
                </CommandGroup>
              ) : null}
              {variant === "cell" && value && !typed ? (
                <CommandGroup>
                  <CommandItem value="__clear__" onSelect={() => { onChange(null); setOpen(false); }}>
                    <X className="size-4" />
                    Clear {meta.label.toLowerCase()}
                  </CommandItem>
                </CommandGroup>
              ) : null}
              {catalog.isError ? <CommandGroup heading="Couldn't load the catalog" /> : null}
              {groups.map((group) => (
              <CommandGroup key={group.heading ?? "all"} heading={group.heading}>
                {group.options.map((option) => (
                  <CommandItem
                    key={option.id}
                    value={option.label}
                    onSelect={() => pick(option)}
                  >
                    <Check
                      className={cn(
                        "size-4",
                        value?.id === option.id ? "opacity-100" : "opacity-0",
                      )}
                    />
                    <span className="min-w-0 flex-1 truncate">{option.label}</span>
                    {option.defaultPrice != null ? (
                      <span className="text-xs tabular-nums text-contrast-medium">
                        {option.defaultPrice}
                      </span>
                    ) : null}
                  </CommandItem>
                ))}
              </CommandGroup>
              ))}
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
      {value && variant === "row" ? (
        <button
          type="button"
          aria-label={`Clear ${meta.label.toLowerCase()}`}
          disabled={disabled}
          onClick={() => onChange(null)}
          className="absolute right-2 grid size-8 place-items-center rounded-full text-contrast-low transition-[background-color,color,transform] duration-100 ease-apple hover:bg-contrast-higher/6 hover:text-contrast-higher active:scale-90"
        >
          <X className="size-4" />
        </button>
      ) : null}
    </div>
  );
}
