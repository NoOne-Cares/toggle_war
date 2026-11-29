import * as React from "react";
import { Check, ChevronsUpDown } from "lucide-react";
import {
  AsYouType,
  isValidPhoneNumber,
  parsePhoneNumberFromString,
  type CountryCode,
} from "libphonenumber-js";

import { cn } from "@/utils/cn";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";

export interface Country {
  iso2: CountryCode;
  name: string;
  dialCode: string;
}

const COUNTRIES: Country[] = [
  { iso2: "US", name: "United States", dialCode: "1" },
  { iso2: "CA", name: "Canada", dialCode: "1" },
  { iso2: "GB", name: "United Kingdom", dialCode: "44" },
  { iso2: "IE", name: "Ireland", dialCode: "353" },
  { iso2: "AU", name: "Australia", dialCode: "61" },
  { iso2: "NZ", name: "New Zealand", dialCode: "64" },
  { iso2: "IN", name: "India", dialCode: "91" },
  { iso2: "PK", name: "Pakistan", dialCode: "92" },
  { iso2: "BD", name: "Bangladesh", dialCode: "880" },
  { iso2: "LK", name: "Sri Lanka", dialCode: "94" },
  { iso2: "NP", name: "Nepal", dialCode: "977" },
  { iso2: "CN", name: "China", dialCode: "86" },
  { iso2: "JP", name: "Japan", dialCode: "81" },
  { iso2: "KR", name: "South Korea", dialCode: "82" },
  { iso2: "SG", name: "Singapore", dialCode: "65" },
  { iso2: "MY", name: "Malaysia", dialCode: "60" },
  { iso2: "ID", name: "Indonesia", dialCode: "62" },
  { iso2: "PH", name: "Philippines", dialCode: "63" },
  { iso2: "TH", name: "Thailand", dialCode: "66" },
  { iso2: "VN", name: "Vietnam", dialCode: "84" },
  { iso2: "AE", name: "United Arab Emirates", dialCode: "971" },
  { iso2: "SA", name: "Saudi Arabia", dialCode: "966" },
  { iso2: "QA", name: "Qatar", dialCode: "974" },
  { iso2: "KW", name: "Kuwait", dialCode: "965" },
  { iso2: "OM", name: "Oman", dialCode: "968" },
  { iso2: "BH", name: "Bahrain", dialCode: "973" },
  { iso2: "IL", name: "Israel", dialCode: "972" },
  { iso2: "TR", name: "Turkey", dialCode: "90" },
  { iso2: "EG", name: "Egypt", dialCode: "20" },
  { iso2: "ZA", name: "South Africa", dialCode: "27" },
  { iso2: "NG", name: "Nigeria", dialCode: "234" },
  { iso2: "KE", name: "Kenya", dialCode: "254" },
  { iso2: "GH", name: "Ghana", dialCode: "233" },
  { iso2: "DE", name: "Germany", dialCode: "49" },
  { iso2: "FR", name: "France", dialCode: "33" },
  { iso2: "ES", name: "Spain", dialCode: "34" },
  { iso2: "PT", name: "Portugal", dialCode: "351" },
  { iso2: "IT", name: "Italy", dialCode: "39" },
  { iso2: "NL", name: "Netherlands", dialCode: "31" },
  { iso2: "BE", name: "Belgium", dialCode: "32" },
  { iso2: "CH", name: "Switzerland", dialCode: "41" },
  { iso2: "AT", name: "Austria", dialCode: "43" },
  { iso2: "SE", name: "Sweden", dialCode: "46" },
  { iso2: "NO", name: "Norway", dialCode: "47" },
  { iso2: "DK", name: "Denmark", dialCode: "45" },
  { iso2: "FI", name: "Finland", dialCode: "358" },
  { iso2: "PL", name: "Poland", dialCode: "48" },
  { iso2: "CZ", name: "Czech Republic", dialCode: "420" },
  { iso2: "GR", name: "Greece", dialCode: "30" },
  { iso2: "RU", name: "Russia", dialCode: "7" },
  { iso2: "UA", name: "Ukraine", dialCode: "380" },
  { iso2: "BR", name: "Brazil", dialCode: "55" },
  { iso2: "MX", name: "Mexico", dialCode: "52" },
  { iso2: "AR", name: "Argentina", dialCode: "54" },
  { iso2: "CL", name: "Chile", dialCode: "56" },
  { iso2: "CO", name: "Colombia", dialCode: "57" },
  { iso2: "PE", name: "Peru", dialCode: "51" },
];

const DEFAULT_COUNTRY_ISO2: CountryCode = "IN";

function getCountryByIso2(iso2?: CountryCode | string | null): Country {
  return (
    COUNTRIES.find((c) => c.iso2 === iso2) ||
    (COUNTRIES.find((c) => c.iso2 === DEFAULT_COUNTRY_ISO2) as Country)
  );
}

interface DerivedState {
  iso2: CountryCode;
  national: string;
}

function deriveStateFromValue(value?: string | null): DerivedState | null {
  if (!value) return null;
  const parsed = parsePhoneNumberFromString(value);
  if (parsed && parsed.country) {
    return {
      iso2: parsed.country,
      national: parsed.formatNational(),
    };
  }
  return null;
}

export interface PhoneInputChangeMeta {
  isValid: boolean;
  country: CountryCode;
  dialCode: string;
  nationalNumber: string;
}

export interface PhoneInputProps extends Omit<
  React.InputHTMLAttributes<HTMLInputElement>,
  "value" | "onChange" | "onBlur" | "defaultValue" | "id"
> {
  value?: string;
  onChange?: (value: string, meta: PhoneInputChangeMeta) => void;
  onBlur?: React.FocusEventHandler<HTMLInputElement>;
  defaultCountry?: CountryCode;
  disabled?: boolean;
  required?: boolean;
  label?: React.ReactNode;
  placeholder?: string;
  error?: string;
  name?: string;
  id?: string;
  className?: string;
  inputClassName?: string;
}

export const PhoneInput = React.forwardRef<HTMLInputElement, PhoneInputProps>(
  function PhoneInput(
    {
      value,
      onChange,
      onBlur,
      defaultCountry = DEFAULT_COUNTRY_ISO2,
      disabled = false,
      required = false,
      label,
      placeholder = "Phone number",
      error,
      name,
      id,
      className,
      inputClassName,
      ...props
    },
    ref,
  ) {
    const isControlled = value !== undefined;

    const [country, setCountry] = React.useState<Country>(() => {
      const derived = isControlled ? deriveStateFromValue(value) : null;
      return getCountryByIso2(derived?.iso2 || defaultCountry);
    });

    const [national, setNational] = React.useState<string>(() => {
      const derived = isControlled ? deriveStateFromValue(value) : null;
      return derived?.national || "";
    });

    const [open, setOpen] = React.useState(false);
    const [touched, setTouched] = React.useState(false);

    const inputRef = React.useRef<HTMLInputElement | null>(null);
    React.useImperativeHandle(ref, () => inputRef.current as HTMLInputElement);

    const e164 = React.useMemo(() => {
      if (!national.trim()) return "";
      const parsed = parsePhoneNumberFromString(national, country.iso2);
      return parsed
        ? parsed.number
        : `+${country.dialCode}${national.replace(/\D/g, "")}`;
    }, [national, country]);

    React.useEffect(() => {
      if (!isControlled) return;
      if (!value) {
        setNational("");
        return;
      }

      if (value === e164) return;

      const derived = deriveStateFromValue(value);
      if (derived) {
        setCountry(getCountryByIso2(derived.iso2));
        setNational(derived.national);
      }
    }, [value, isControlled, e164]);

    const isValid = React.useMemo(() => {
      if (!national.trim()) return false;
      try {
        return isValidPhoneNumber(national, country.iso2);
      } catch {
        return false;
      }
    }, [national, country]);

    // Combines internal touched state validation with the external "error" prop
    const internalError = touched && national.trim().length > 0 && !isValid;
    const isError = internalError || !!error;
    const errorMessage =
      error || (internalError ? "Enter a valid phone number" : "");

    function emitChange(nextNational: string, nextCountry: Country) {
      const parsed = parsePhoneNumberFromString(nextNational, nextCountry.iso2);
      const nextE164 = parsed
        ? parsed.number
        : nextNational.trim()
          ? `+${nextCountry.dialCode}${nextNational.replace(/\D/g, "")}`
          : "";
      const nextIsValid = nextNational.trim()
        ? isValidPhoneNumber(nextNational, nextCountry.iso2)
        : false;

      onChange?.(nextE164, {
        isValid: nextIsValid,
        country: nextCountry.iso2,
        dialCode: nextCountry.dialCode,
        nationalNumber: nextNational,
      });
    }

    function handleCountrySelect(nextIso2: CountryCode) {
      const nextCountry = getCountryByIso2(nextIso2);
      setCountry(nextCountry);
      setOpen(false);

      const digitsOnly = national.replace(/\D/g, "");
      const formatter = new AsYouType(nextCountry.iso2);
      const reformatted = formatter.input(digitsOnly);

      setNational(reformatted);
      emitChange(reformatted, nextCountry);
      inputRef.current?.focus();
    }

    function handleInputChange(e: React.ChangeEvent<HTMLInputElement>) {
      const raw = e.target.value;
      const formatter = new AsYouType(country.iso2);
      const formatted = formatter.input(raw);

      setNational(formatted);
      emitChange(formatted, country);
    }

    function handleBlur(e: React.FocusEvent<HTMLInputElement>) {
      setTouched(true);
      onBlur?.(e);
    }

    return (
      <div className={cn("w-full space-y-1.5", className)}>
        {label ? (
          <Label htmlFor={id} className="text-contrast-medium gap-0.5">
            {label}
            {required ? <span className="text-destructive">*</span> : null}
          </Label>
        ) : null}

        <div
          className={cn(
            "flex h-9 items-stretch rounded-md bg-bg-light dark:bg-bg-lighter transition-shadow duration-200 ease-apple",
            // Apply ONLY default primary focus styles when valid
            !isError &&
              "shadow-[0_0_0_0.0625rem_var(--color-border),0_0.0625rem_0.0625rem_hsl(0_0%_0%/0.04)] dark:shadow-[0_0_0_0.0625rem_var(--color-border)] focus-within:shadow-[0_0_0_0.0625rem_var(--color-primary),0_0_0_0.21875rem_hsl(var(--color-primary-h)_var(--color-primary-s)_var(--color-primary-l)/0.28)]",
            // Apply ONLY red error focus styles when invalid to avoid color mixing
            isError &&
              "shadow-[0_0_0_0.0625rem_var(--color-error),0_0_0_0.21875rem_hsl(var(--color-error-h)_var(--color-error-s)_var(--color-error-l)/0.24)]",
            disabled && "opacity-50",
          )}
        >
          <Popover open={open} onOpenChange={setOpen}>
            <PopoverTrigger
              aria-expanded={open}
              aria-label={`Country code: ${country.name} (+${country.dialCode})`}
              disabled={disabled}
              className={cn(
                "flex shrink-0 items-center gap-1 rounded-l-md rounded-r-none px-3 text-sm outline-none transition-colors duration-150 ease-apple",
                "shadow-[inset_-0.0625rem_0_0_0_var(--color-border)]",
                "hover:bg-contrast-higher/[0.05] focus-visible:bg-contrast-higher/[0.05] disabled:opacity-50",
              )}
            >
              <span className="text-sm tabular-nums">+{country.dialCode}</span>
              <ChevronsUpDown className="h-3.5 w-3.5 shrink-0 opacity-50" />
            </PopoverTrigger>
            <PopoverContent className="w-65 p-0" align="start">
              <Command
                filter={(itemValue, search) => {
                  const c = COUNTRIES.find(
                    (country) =>
                      `${country.iso2}-${country.dialCode}` === itemValue,
                  );
                  if (!c) return 0;
                  const haystack =
                    `${c.name} ${c.dialCode} ${c.iso2}`.toLowerCase();
                  return haystack.includes(search.toLowerCase()) ? 1 : 0;
                }}
              >
                <CommandInput placeholder="Search country or code..." />
                <CommandList>
                  <CommandEmpty>No country found.</CommandEmpty>
                  <CommandGroup>
                    {COUNTRIES.map((c) => (
                      <CommandItem
                        key={c.iso2}
                        value={`${c.iso2}-${c.dialCode}`}
                        onSelect={() => handleCountrySelect(c.iso2)}
                        className="flex items-center justify-between"
                      >
                        <span className="truncate">{c.name}</span>
                        <span className="ml-2 flex items-center gap-2 text-muted-foreground">
                          <span className="tabular-nums">+{c.dialCode}</span>
                          <Check
                            className={cn(
                              "h-4 w-4",
                              c.iso2 === country.iso2
                                ? "opacity-100"
                                : "opacity-0",
                            )}
                          />
                        </span>
                      </CommandItem>
                    ))}
                  </CommandGroup>
                </CommandList>
              </Command>
            </PopoverContent>
          </Popover>

          <Input
            ref={inputRef}
            id={id}
            name={name}
            type="tel"
            inputMode="tel"
            autoComplete="tel-national"
            placeholder={placeholder}
            disabled={disabled}
            required={required}
            aria-invalid={isError}
            aria-describedby={errorMessage && id ? `${id}-error` : undefined}
            className={cn(
              "h-full rounded-l-none rounded-r-md bg-transparent shadow-none hover:bg-transparent hover:shadow-none focus-visible:bg-transparent focus-visible:shadow-none aria-invalid:shadow-none",
              inputClassName,
            )}
            value={national}
            onChange={handleInputChange}
            onBlur={handleBlur}
            {...props}
          />
        </div>

        {errorMessage ? (
          <p
            id={id ? `${id}-error` : undefined}
            className="text-sm text-destructive"
          >
            {errorMessage}
          </p>
        ) : null}
      </div>
    );
  },
);

PhoneInput.displayName = "PhoneInput";

export default PhoneInput;
