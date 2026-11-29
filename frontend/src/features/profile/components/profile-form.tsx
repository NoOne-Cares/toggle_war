import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { isAxiosError } from "axios";
import { toast } from "sonner";

import type { Profile } from "@/features/profile/api/profile-api";
import { stepOf, useSaveProfile } from "@/features/profile/hooks/use-profile";
import {
  makeProfileSchema,
  type ProfileFormValues,
} from "@/features/profile/schemas";
import { ColorPicker } from "@/features/profile/components/color-picker";
import { getApiErrorMessage } from "@/features/auth/lib/session";
import { apiErrorText } from "@/features/appointments/lib/api-error";
import { Section, SettingsGroup } from "@/features/dashboard/components/page";
import { DENTAL_DEPARTMENTS, DENTIST_ROLE } from "@/features/users/lib/roles";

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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";

// One labelled field per row: label beside the control on wider screens, above it on phones.
const rowClass =
  "grid gap-1.5 px-4 py-3 sm:grid-cols-[10rem_1fr] sm:items-start sm:gap-x-6";
const labelClass = "sm:pt-2";

interface ProfileFormProps {
  profile: Profile;
  /** Called after Save succeeds or Cancel is pressed. */
  onDone: () => void;
}

export function ProfileForm({ profile, onDone }: ProfileFormProps) {
  const isDoctor = profile.roles.includes(DENTIST_ROLE);
  const save = useSaveProfile();
  const [formError, setFormError] = useState<string | null>(null);

  const form = useForm<ProfileFormValues>({
    resolver: zodResolver(makeProfileSchema(isDoctor)),
    mode: "onTouched",
    defaultValues: {
      firstName: profile.firstName,
      lastName: profile.lastName,
      phone: profile.phone ?? "",
      department: profile.department ?? "",
      registrationNumber: profile.registrationNumber ?? "",
      colorCode: profile.colorCode ?? "",
    },
  });

  const { isDirty, dirtyFields } = form.formState;

  const onSubmit = form.handleSubmit(async (values) => {
    setFormError(null);

    // PATCH /users/me takes a phone number or nothing: it can't clear one.
    if (!values.phone && profile.phone) {
      form.setError("phone", {
        type: "manual",
        message: "A phone number can be changed, but not removed",
      });
      return;
    }

    const basicChanged =
      dirtyFields.firstName || dirtyFields.lastName || dirtyFields.phone;
    const doctorChanged =
      isDoctor &&
      (dirtyFields.department ||
        dirtyFields.registrationNumber ||
        dirtyFields.colorCode);

    try {
      await save.mutateAsync({
        userId: profile.id,
        basic: basicChanged
          ? {
              firstName: values.firstName.trim(),
              lastName: values.lastName.trim(),
              ...(values.phone ? { phone: values.phone } : {}),
            }
          : undefined,
        doctor: doctorChanged
          ? {
              department: values.department ?? "",
              registrationNumber: (values.registrationNumber ?? "").trim(),
              colorCode: values.colorCode || undefined,
            }
          : undefined,
      });
      toast.success("Profile updated");
      onDone();
    } catch (error) {
      if (isAxiosError(error) && error.response?.status === 409) {
        const message = getApiErrorMessage(
          error,
          "That value is already in use",
        );
        if (stepOf(error) === "basic") {
          // The phone number belongs to someone else in this clinic.
          form.setError("phone", { type: "server", message });
        } else {
          // A doctor-only unique field: registration number or colour.
          form.setError(
            /colou?r/i.test(message) ? "colorCode" : "registrationNumber",
            { type: "server", message },
          );
        }
        return;
      }
      setFormError(
        isAxiosError(error) && !error.response
          ? "Can't reach the server. Check your connection and try again."
          : apiErrorText(error, "Couldn't save your profile. Please try again."),
      );
    }
  });

  const cancel = () => {
    form.reset();
    onDone();
  };

  return (
    <Form {...form}>
      <form
        onSubmit={onSubmit}
        noValidate
        aria-label="Edit profile"
        className="flex flex-col gap-(--page-gap)"
      >
        {formError ? (
          <Alert variant="destructive">
            <AlertDescription>{formError}</AlertDescription>
          </Alert>
        ) : null}

        <Section title="Personal information">
          <SettingsGroup>
            <FormField
              control={form.control}
              name="firstName"
              render={({ field }) => (
                <FormItem className={rowClass}>
                  <FormLabel className={labelClass}>First name</FormLabel>
                  <div className="min-w-0 space-y-1.5">
                    <FormControl>
                      <Input
                        autoComplete="given-name"
                        maxLength={50}
                        autoFocus
                        {...field}
                      />
                    </FormControl>
                    <FormMessage />
                  </div>
                </FormItem>
              )}
            />

            <FormField
              control={form.control}
              name="lastName"
              render={({ field }) => (
                <FormItem className={rowClass}>
                  <FormLabel className={labelClass}>Last name</FormLabel>
                  <div className="min-w-0 space-y-1.5">
                    <FormControl>
                      <Input
                        autoComplete="family-name"
                        maxLength={50}
                        {...field}
                      />
                    </FormControl>
                    <FormMessage />
                  </div>
                </FormItem>
              )}
            />

            {/* The sign-in email is an identifier, so it is shown but not editable here. */}
            <div className={rowClass}>
              <Label
                htmlFor="profile-email"
                className={`text-contrast-medium ${labelClass}`}
              >
                Email
              </Label>
              <div className="min-w-0 space-y-1.5">
                <Input
                  id="profile-email"
                  value={profile.email ?? ""}
                  readOnly
                  disabled
                  aria-describedby="profile-email-hint"
                />
                <p
                  id="profile-email-hint"
                  className="text-xs max-sm:text-[0.75rem] text-contrast-medium"
                >
                  Your sign-in email can&apos;t be changed here.
                </p>
              </div>
            </div>

            <FormField
              control={form.control}
              name="phone"
              render={({ field, fieldState }) => (
                <FormItem className={rowClass}>
                  <FormLabel className={labelClass}>Phone</FormLabel>
                  <div className="min-w-0">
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
                </FormItem>
              )}
            />
          </SettingsGroup>
        </Section>

        {isDoctor ? (
          <Section title="Professional details">
            <SettingsGroup>
              <FormField
                control={form.control}
                name="department"
                render={({ field }) => (
                  <FormItem className={rowClass}>
                    <FormLabel className={labelClass}>Department</FormLabel>
                    <div className="min-w-0 space-y-1.5">
                      <Select
                        value={field.value ?? ""}
                        onValueChange={field.onChange}
                      >
                        <FormControl>
                          <SelectTrigger
                            className="w-full"
                            onBlur={field.onBlur}
                          >
                            <SelectValue placeholder="Select a department" />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          {DENTAL_DEPARTMENTS.map((d) => (
                            <SelectItem key={d} value={d}>
                              {d}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <FormMessage />
                    </div>
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="registrationNumber"
                render={({ field }) => (
                  <FormItem className={rowClass}>
                    <FormLabel className={labelClass}>
                      Registration number
                    </FormLabel>
                    <div className="min-w-0 space-y-1.5">
                      <FormControl>
                        <Input autoComplete="off" maxLength={50} {...field} />
                      </FormControl>
                      <FormMessage />
                    </div>
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="colorCode"
                render={({ field }) => (
                  <FormItem className={rowClass}>
                    <FormLabel className={labelClass} htmlFor="profile-colour">
                      Calendar colour
                    </FormLabel>
                    <div className="min-w-0 space-y-1.5">
                      <ColorPicker
                        id="profile-colour"
                        value={field.value}
                        onChange={(v) =>
                          form.setValue("colorCode", v, {
                            shouldDirty: true,
                            shouldTouch: true,
                          })
                        }
                      />
                      <FormMessage />
                    </div>
                  </FormItem>
                )}
              />
            </SettingsGroup>
          </Section>
        ) : null}

        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button
            type="button"
            variant="outline"
            onClick={cancel}
            disabled={save.isPending}
          >
            Cancel
          </Button>
          <Button type="submit" disabled={!isDirty || save.isPending}>
            {save.isPending ? <Spinner className="text-white" /> : null}
            {save.isPending ? "Saving…" : "Save changes"}
          </Button>
        </div>
      </form>
    </Form>
  );
}
