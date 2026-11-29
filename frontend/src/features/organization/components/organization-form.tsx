import { useState } from "react";
import { useFieldArray, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { isAxiosError } from "axios";
import { Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";

import type {
  OrganizationDetails,
  OrganizationUpdate,
} from "@/features/organization/api/organization-api";
import { useSaveOrganization } from "@/features/organization/hooks/use-organization";
import {
  organizationSchema,
  type OrganizationFormValues,
} from "@/features/organization/schemas";
import { apiErrorText } from "@/features/appointments/lib/api-error";
import { Section, SettingsGroup } from "@/features/dashboard/components/page";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PhoneInput } from "@/components/phone-input";
import { Spinner } from "@/components/ui/spinner";
import { TimePicker } from "@/components/ui/time-picker";
import { TimezoneSelect } from "@/components/ui/timezone-select";
import { browserTimeZone } from "@/features/appointments/lib/timezone";

const rowClass =
  "grid gap-1.5 px-4 py-3 sm:grid-cols-[10rem_1fr] sm:items-start sm:gap-x-6";
const labelClass = "sm:pt-2";
const MAX_CONTACTS = 5;

type TextName =
  | "name"
  | "addressLine1"
  | "addressLine2"
  | "city"
  | "state"
  | "postalCode";

interface OrganizationFormProps {
  organization: OrganizationDetails;
  /** Called after Save succeeds or Cancel is pressed. */
  onDone: () => void;
}

export function OrganizationForm({
  organization,
  onDone,
}: OrganizationFormProps) {
  const save = useSaveOrganization();
  const [formError, setFormError] = useState<string | null>(null);

  const defaults: OrganizationFormValues = {
    name: organization.name,
    addressLine1: organization.addressLine1,
    addressLine2: organization.addressLine2 ?? "",
    city: organization.city,
    state: organization.state,
    postalCode: organization.postalCode,
    contactNumbers: organization.contactNumbers.map((value) => ({ value })),
    openingTime: organization.openingTime,
    closingTime: organization.closingTime,
    timezone: organization.timezone ?? browserTimeZone(),
  };

  const form = useForm<OrganizationFormValues>({
    resolver: zodResolver(organizationSchema),
    mode: "onTouched",
    defaultValues: defaults,
  });
  const contacts = useFieldArray({
    control: form.control,
    name: "contactNumbers",
  });

  const onSubmit = form.handleSubmit(async (values) => {
    setFormError(null);

    // Send only what changed: the API needs at least one field.
    const changes: OrganizationUpdate = {};
    const text = [
      "name",
      "addressLine1",
      "city",
      "state",
      "postalCode",
    ] as const;
    for (const key of text) {
      if (values[key].trim() !== organization[key]) {
        changes[key] = values[key].trim();
      }
    }
    if (values.addressLine2.trim() !== (organization.addressLine2 ?? "")) {
      changes.addressLine2 = values.addressLine2.trim();
    }
    const numbers = values.contactNumbers.map((c) => c.value);
    if (
      JSON.stringify(numbers) !== JSON.stringify(organization.contactNumbers)
    ) {
      changes.contactNumbers = numbers;
    }
    if (
      values.openingTime !== organization.openingTime ||
      values.closingTime !== organization.closingTime
    ) {
      // Validated against each other, so they travel together.
      changes.openingTime = values.openingTime;
      changes.closingTime = values.closingTime;
    }

    if (values.timezone !== defaults.timezone) {
      changes.timezone = values.timezone;
    }

    if (Object.keys(changes).length === 0) {
      onDone();
      return;
    }

    try {
      await save.mutateAsync(changes);
      toast.success("Organization updated");
      onDone();
    } catch (error) {
      setFormError(
        isAxiosError(error) && !error.response
          ? "Can't reach the server. Check your connection and try again."
          : apiErrorText(
              error,
              "Couldn't save the organization. Please try again.",
            ),
      );
    }
  });

  const cancel = () => {
    form.reset(defaults);
    onDone();
  };

  const textField = (
    name: TextName,
    label: string,
    props: React.ComponentProps<typeof Input> = {},
  ) => (
    <FormField
      control={form.control}
      name={name}
      render={({ field }) => (
        <FormItem className={rowClass}>
          <FormLabel className={labelClass}>{label}</FormLabel>
          <div className="min-w-0 space-y-1.5">
            <FormControl>
              <Input {...props} {...field} />
            </FormControl>
            <FormMessage />
          </div>
        </FormItem>
      )}
    />
  );

  const timeField = (name: "openingTime" | "closingTime", label: string) => (
    <FormField
      control={form.control}
      name={name}
      render={({ field }) => (
        <FormItem className={rowClass}>
          <FormLabel className={labelClass}>{label}</FormLabel>
          <div className="min-w-0 space-y-1.5">
            <FormControl>
              <TimePicker className="sm:max-w-44" {...field} />
            </FormControl>
            <FormMessage />
          </div>
        </FormItem>
      )}
    />
  );

  return (
    <Form {...form}>
      <form
        onSubmit={onSubmit}
        noValidate
        aria-label="Edit organization"
        className="flex flex-col gap-(--page-gap)"
      >
        {formError ? (
          <Alert variant="destructive">
            <AlertDescription>{formError}</AlertDescription>
          </Alert>
        ) : null}

        <Section title="Clinic">
          <SettingsGroup>
            {textField("name", "Clinic name", {
              autoComplete: "organization",
              maxLength: 100,
              autoFocus: true,
            })}

            {/* Identity fields are fixed at registration. */}
            <div className={rowClass}>
              <Label
                htmlFor="org-slug"
                className={`text-contrast-medium ${labelClass}`}
              >
                Clinic ID
              </Label>
              <div className="min-w-0 space-y-1.5">
                <Input
                  id="org-slug"
                  value={organization.slug}
                  readOnly
                  disabled
                />
              </div>
            </div>
            <div className={rowClass}>
              <Label
                htmlFor="org-reg"
                className={`text-contrast-medium ${labelClass}`}
              >
                Registration number
              </Label>
              <div className="min-w-0 space-y-1.5">
                <Input
                  id="org-reg"
                  value={organization.clinicRegistrationNumber}
                  readOnly
                  disabled
                  aria-describedby="org-fixed-hint"
                />
                <p
                  id="org-fixed-hint"
                  className="text-xs max-sm:text-[0.75rem] text-contrast-medium"
                >
                  The clinic ID and registration number are fixed at
                  registration.
                </p>
              </div>
            </div>
          </SettingsGroup>
        </Section>

        <Section title="Address">
          <SettingsGroup>
            {textField("addressLine1", "Address line 1", {
              autoComplete: "address-line1",
              maxLength: 200,
            })}
            {textField("addressLine2", "Address line 2", {
              autoComplete: "address-line2",
              maxLength: 200,
              placeholder: "Optional",
            })}
            {textField("city", "City", { autoComplete: "address-level2" })}
            {textField("state", "State", { autoComplete: "address-level1" })}
            {textField("postalCode", "Postal code", {
              autoComplete: "postal-code",
              maxLength: 20,
            })}
          </SettingsGroup>
        </Section>

        <Section title="Contact numbers">
          <SettingsGroup>
            {contacts.fields.map((item, index) => (
              <FormField
                key={item.id}
                control={form.control}
                name={`contactNumbers.${index}.value`}
                render={({ field, fieldState }) => (
                  <FormItem className={rowClass}>
                    <FormLabel className={labelClass}>
                      {index === 0 ? "Primary" : `Number ${index + 1}`}
                    </FormLabel>
                    <div className="flex min-w-0 items-start gap-2">
                      <div className="min-w-0 flex-1">
                        <FormControl>
                          <PhoneInput
                            ref={field.ref}
                            name={field.name}
                            value={field.value ?? ""}
                            onChange={(value) => field.onChange(value)}
                            onBlur={field.onBlur}
                            defaultCountry="IN"
                            placeholder="Phone number"
                            error={fieldState.error?.message}
                          />
                        </FormControl>
                      </div>
                      {contacts.fields.length > 1 ? (
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          aria-label={`Remove number ${index + 1}`}
                          onClick={() => contacts.remove(index)}
                        >
                          <Trash2 />
                        </Button>
                      ) : null}
                    </div>
                  </FormItem>
                )}
              />
            ))}
            {contacts.fields.length < MAX_CONTACTS ? (
              <div className="px-4 py-3">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => contacts.append({ value: "" })}
                >
                  <Plus />
                  Add a number
                </Button>
              </div>
            ) : null}
          </SettingsGroup>
        </Section>

        <Section
          title="Clinic hours"
          description="Appointments can only be booked within these hours. The time zone decides what today means."
        >
          <SettingsGroup>
            {timeField("openingTime", "Opens")}
            {timeField("closingTime", "Closes")}
            <FormField
              control={form.control}
              name="timezone"
              render={({ field }) => (
                <FormItem className={rowClass}>
                  <FormLabel className={labelClass}>Time zone</FormLabel>
                  <div className="min-w-0 space-y-1.5">
                    <FormControl>
                      <TimezoneSelect className="sm:max-w-80" {...field} />
                    </FormControl>
                    <FormMessage />
                  </div>
                </FormItem>
              )}
            />
          </SettingsGroup>
        </Section>

        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button
            type="button"
            variant="outline"
            onClick={cancel}
            disabled={save.isPending}
          >
            Cancel
          </Button>
          <Button type="submit" disabled={save.isPending}>
            {save.isPending ? <Spinner className="text-white" /> : null}
            {save.isPending ? "Saving…" : "Save changes"}
          </Button>
        </div>
      </form>
    </Form>
  );
}
