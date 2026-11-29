import { useState } from "react";
import { flushSync } from "react-dom";
import { useNavigate } from "react-router-dom";
import { useForm, useWatch, type Path } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { isAxiosError } from "axios";

import { AuthCard } from "@/features/auth/components/auth-layout";
import { registerSchema, type RegisterValues } from "@/features/auth/schemas";
import { DentistDetailsDialog } from "@/features/auth/components/dentist-details-dialog";
import { authApi } from "@/features/auth/api/auth-api";
import {
  getApiErrorMessage,
  setPendingVerification,
} from "@/features/auth/lib/session";
import { parseApiError } from "@/features/appointments/lib/api-error";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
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
import { PasswordInput } from "@/components/ui/password-input";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Spinner } from "@/components/ui/spinner";
import { AnimatedLink } from "@/components/animated-link";

// The dentist details are edited in their own dialog, not as a plain text field.
type FieldName = Exclude<Path<RegisterValues>, `dentist${string}`>;

type FieldConfig = {
  name: FieldName;
  label: string;
  placeholder: string;
  type?: string;
  autoComplete?: string;
  maxLength?: number;
  half?: boolean;
  phone?: boolean;
};

const stepFields: FieldConfig[][] = [
  [
    {
      name: "firstName",
      label: "First name",
      placeholder: "Jane",
      autoComplete: "given-name",
      half: true,
    },
    {
      name: "lastName",
      label: "Last name",
      placeholder: "Doe",
      autoComplete: "family-name",
      half: true,
    },
    {
      name: "email",
      label: "Email",
      placeholder: "you@example.com",
      type: "email",
      autoComplete: "email",
    },
    {
      name: "phone",
      phone: true,
      label: "Phone (optional)",
      placeholder: "98765 43210",
    },
    {
      name: "password",
      label: "Password",
      placeholder: "",
      type: "password",
      autoComplete: "new-password",
    },
  ],
  [
    {
      name: "organizationName",
      half: true,
      label: "Clinic name",
      placeholder: "Bright Smile Dental",
    },
    {
      name: "organizationSlug",
      half: true,
      label: "Clinic ID",
      placeholder: "bright-smile",
    },
    {
      name: "clinicRegistrationNumber",
      label: "Registration number",
      placeholder: "REG-12345",
    },
    {
      name: "contactNumber",
      phone: true,
      label: "Clinic contact number",
      placeholder: "98765 43210",
    },
  ],
  [
    {
      name: "addressLine1",
      label: "Address line 1",
      placeholder: "Street address",
    },
    {
      name: "addressLine2",
      label: "Address line 2 (optional)",
      placeholder: "Suite, floor, etc.",
    },
    { name: "city", label: "City", placeholder: "City", half: true },
    { name: "state", label: "State", placeholder: "State", half: true },
    {
      name: "postalCode",
      label: "Postal code",
      placeholder: "Postal code",
      half: true,
    },
    {
      name: "countryCode",
      label: "Country code",
      placeholder: "IN",
      maxLength: 2,
      half: true,
    },
  ],
];

const stepTitles = ["Your details", "Clinic details", "Clinic address"];

const allFields = stepFields.flat();

export default function RegisterPage() {
  const navigate = useNavigate();
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [step, setStep] = useState(0);
  const [dentistOpen, setDentistOpen] = useState(false);

  const form = useForm<RegisterValues>({
    resolver: zodResolver(registerSchema),
    defaultValues: {
      organizationName: "",
      organizationSlug: "",
      clinicRegistrationNumber: "",
      contactNumber: "",
      addressLine1: "",
      addressLine2: "",
      city: "",
      state: "",
      postalCode: "",
      countryCode: "IN",
      firstName: "",
      lastName: "",
      phone: "",
      email: "",
      password: "",
    },
  });

  const dentist = useWatch({ control: form.control, name: "dentist" });

  const onSubmit = async ({
    contactNumber,
    dentist,
    ...values
  }: RegisterValues) => {
    setSubmitError(null);
    setIsSubmitting(true);
    const organizationSlug = values.organizationSlug.replace(/-+$/, "");
    try {
      await authApi.register({
        ...values,
        organizationSlug,
        addressLine2: values.addressLine2 || undefined,
        phone: values.phone || undefined,
        contactNumbers: [contactNumber],
        // A dentist owner also holds the Doctor role; the three fields go with it.
        isDoctor: Boolean(dentist),
        ...(dentist ?? {}),
      });
      setPendingVerification(
        { organizationSlug, email: values.email },
        { codeJustSent: true },
      );
      navigate("/auth/verify-email");
    } catch (error) {
      if (!applyServerErrors(error)) {
        setSubmitError(
          isAxiosError(error)
            ? getApiErrorMessage(error, "Could not create your account")
            : "Something went wrong. Please try again.",
        );
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const focusField = (name: FieldName) => {
    const targetStep = stepFields.findIndex((fields) =>
      fields.some((f) => f.name === name),
    );
    // The field's step must be on screen before its input can take focus.
    flushSync(() => setStep(targetStep));
    form.setFocus(name);
  };

  /** Puts a server-side error on the field it belongs to. Returns true if handled. */
  const applyServerErrors = (error: unknown) => {
    // A 400 carries per-field messages under details.fieldErrors.
    const { status, message, fields } = parseApiError(error, "");
    const errors: [FieldName, string][] = [];

    // A problem with the dentist details: send the user back to that dialog.
    const own = ["department", "registrationNumber", "colorCode"].find(
      (key) => key in fields,
    );
    if (own) {
      setSubmitError(fields[own]);
      setStep(0);
      setDentistOpen(true);
      return true;
    }

    for (const [key, text] of Object.entries(fields)) {
      const name = key === "contactNumbers" ? "contactNumber" : key;
      if (allFields.some((f) => f.name === name)) {
        errors.push([name as FieldName, text]);
      }
    }
    if (errors.length === 0 && status === 409) {
      if (/slug/i.test(message)) errors.push(["organizationSlug", message]);
      else if (/registration/i.test(message))
        errors.push(["clinicRegistrationNumber", message]);
    }

    if (errors.length === 0) return false;
    errors.forEach(([name, text]) => form.setError(name, { message: text }));
    focusField(errors[0][0]);
    return true;
  };

  const goNext = async () => {
    const valid = await form.trigger(
      stepFields[step].map((f) => f.name),
      { shouldFocus: true },
    );
    if (valid) setStep((s) => s + 1);
  };

  const isLastStep = step === stepFields.length - 1;

  const renderField = ({
    name,
    label,
    placeholder,
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    half: _half,
    phone,
    type,
    ...inputProps
  }: FieldConfig) => (
    <FormField
      key={name}
      control={form.control}
      name={name}
      render={({ field, fieldState }) => (
        <FormItem>
          <FormLabel>{label}</FormLabel>
          <FormControl>
            {phone ? (
              <PhoneInput
                ref={field.ref}
                name={field.name}
                value={field.value ?? ""}
                onChange={(value) => field.onChange(value)}
                onBlur={field.onBlur}
                defaultCountry="IN"
                placeholder={placeholder}
                error={fieldState.error?.message}
              />
            ) : type === "password" ? (
              <PasswordInput {...inputProps} {...field} />
            ) : (
              <Input
                type={type}
                placeholder={placeholder}
                {...inputProps}
                {...field}
              />
            )}
          </FormControl>
          {phone ? null : <FormMessage />}
        </FormItem>
      )}
    />
  );

  const renderFields = (fields: FieldConfig[]) => {
    const out: React.ReactNode[] = [];
    for (let i = 0; i < fields.length; i++) {
      const current = fields[i];
      const next = fields[i + 1];
      if (current.half && next?.half) {
        out.push(
          <div key={current.name} className="grid grid-cols-2 items-start gap-3">
            {renderField(current)}
            {renderField(next)}
          </div>,
        );
        i++;
      } else {
        out.push(renderField(current));
      }
    }
    return out;
  };

  return (
    <AuthCard
      title="Register your clinic"
      description={`${stepTitles[step]} · Step ${step + 1} of ${stepFields.length}`}
      footer={
        <>
          Already have an account?{" "}
          <AnimatedLink
            to="/auth/login"
            className="text-primary underline-offset-4 hover:underline"
          >
            Sign in
          </AnimatedLink>
        </>
      }
    >
      <Form {...form}>
        <form
          onSubmit={form.handleSubmit(onSubmit)}
          className="flex flex-col gap-4"
        >
          {submitError ? (
            <Alert variant="destructive">
              <AlertDescription>{submitError}</AlertDescription>
            </Alert>
          ) : null}

          {renderFields(stepFields[step])}

          {step === 0 ? (
            <div className="flex items-start gap-3 rounded-md bg-bg-light p-3 shadow-[0_0_0_0.0625rem_var(--color-border)]">
              <Checkbox
                id="is-dentist"
                className="mt-0.5"
                checked={Boolean(dentist)}
                onCheckedChange={(checked) => {
                  // Choosing "yes" collects the details first; the box ticks once saved.
                  if (checked) setDentistOpen(true);
                  else
                    form.setValue("dentist", undefined, { shouldDirty: true });
                }}
              />
              <div className="min-w-0 flex-1">
                <Label htmlFor="is-dentist" className="cursor-pointer">
                  Are you a dentist?
                </Label>
                <p className="mt-1 text-xs text-contrast-medium">
                  {dentist
                    ? `${dentist.department} · ${dentist.registrationNumber}`
                    : "Add your registration number and department."}
                </p>
              </div>
              {dentist ? (
                <>
                  <span
                    aria-hidden
                    title="Calendar colour"
                    className="mt-0.5 size-4 shrink-0 rounded-full"
                    style={{ backgroundColor: dentist.colorCode }}
                  />
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="-my-1 -mr-1"
                    onClick={() => setDentistOpen(true)}
                  >
                    Edit
                  </Button>
                </>
              ) : null}
            </div>
          ) : null}

          {step > 0 ? (
            <div className="flex gap-3">
              <Button
                type="button"
                variant="outline"
                className="flex-1"
                onClick={() => setStep((s) => s - 1)}
              >
                Back
              </Button>
              {isLastStep ? (
                <Button
                  key="submit"
                  type="submit"
                  disabled={isSubmitting}
                  aria-busy={isSubmitting}
                  className="flex-1 btn"
                >
                  {isSubmitting ? <Spinner className="text-current" /> : null}
                  {isSubmitting ? "Creating account…" : "Create account"}
                </Button>
              ) : (
                <Button
                  key="next"
                  type="button"
                  onClick={goNext}
                  className="flex-1 btn"
                >
                  Next
                </Button>
              )}
            </div>
          ) : (
            <Button type="button" onClick={goNext} className="w-full btn">
              Next
            </Button>
          )}
        </form>
      </Form>
      <DentistDetailsDialog
        open={dentistOpen}
        onOpenChange={setDentistOpen}
        initial={dentist}
        onSave={(details) =>
          form.setValue("dentist", details, { shouldDirty: true })
        }
      />
    </AuthCard>
  );
}
