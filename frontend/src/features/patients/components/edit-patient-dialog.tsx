import { useState } from "react";
import { toast } from "sonner";

import { Field } from "@/features/appointments/components/form-field";
import {
  parseApiError,
  type ApiFailure,
} from "@/features/appointments/lib/api-error";
import {
  type Patient,
  type PatientPatch,
} from "@/features/patients/api/patients-api";
import { useUpdatePatient } from "@/features/patients/hooks/use-patients";

import { PhoneInput } from "@/components/phone-input";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";

interface EditPatientDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  patient: Patient | null;
}

const GENDERS = ["Male", "Female", "Other"] as const;

export function EditPatientDialog(props: EditPatientDialogProps) {
  // The form mounts only while open, so it always starts from the saved details.
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent className="sm:max-w-[30rem]">
        {props.open && props.patient ? (
          <EditForm {...props} patient={props.patient} />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

function EditForm({
  onOpenChange,
  patient,
}: EditPatientDialogProps & { patient: Patient }) {
  const update = useUpdatePatient();

  const [firstName, setFirstName] = useState(patient.firstName);
  const [lastName, setLastName] = useState(patient.lastName);
  const [phone, setPhone] = useState(patient.phone);
  const [phoneValid, setPhoneValid] = useState(true);
  const [email, setEmail] = useState(patient.email ?? "");
  const [age, setAge] = useState(patient.age === null ? "" : String(patient.age));
  const [gender, setGender] = useState(patient.gender ?? "");

  const [submitted, setSubmitted] = useState(false);
  const [failure, setFailure] = useState<ApiFailure | null>(null);

  const errors: Record<string, string> = {};
  if (!firstName.trim()) errors.firstName = "Enter a first name.";
  if (!lastName.trim()) errors.lastName = "Enter a last name.";
  if (!phone) errors.phone = "Enter a phone number.";
  else if (!phoneValid) errors.phone = "Enter a valid phone number.";
  if (email && !/^\S+@\S+\.\S+$/.test(email.trim())) {
    errors.email = "Enter a valid email address.";
  }
  if (age && !(Number(age) >= 0 && Number(age) <= 150)) {
    errors.age = "Age must be between 0 and 150.";
  }
  const shown = (field: string) =>
    (submitted ? errors[field] : undefined) ?? failure?.fields[field];

  // Only what changed is sent; the API needs at least one field.
  const patch: PatientPatch = {};
  if (firstName.trim() !== patient.firstName) patch.firstName = firstName.trim();
  if (lastName.trim() !== patient.lastName) patch.lastName = lastName.trim();
  if (phone !== patient.phone) patch.phone = phone;
  if (email.trim() !== (patient.email ?? "") && email.trim()) {
    patch.email = email.trim();
  }
  if (age !== (patient.age === null ? "" : String(patient.age)) && age) {
    patch.age = Number(age);
  }
  if (gender !== (patient.gender ?? "") && gender) patch.gender = gender;
  const changed = Object.keys(patch).length > 0;

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitted(true);
    if (Object.keys(errors).length > 0 || !changed) return;
    setFailure(null);
    update.mutate(
      { id: patient.id, patch },
      {
        onSuccess: () => {
          toast.success("Patient details saved");
          onOpenChange(false);
        },
        onError: (error) =>
          setFailure(parseApiError(error, "Couldn't save the patient.")),
      },
    );
  };

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-5">
      <DialogHeader>
        <DialogTitle>Edit patient</DialogTitle>
        <DialogDescription>
          Update the details on file for {patient.firstName} {patient.lastName}.
        </DialogDescription>
      </DialogHeader>

      {failure && Object.keys(failure.fields).length === 0 ? (
        <Alert variant="destructive">
          <AlertDescription>{failure.message}</AlertDescription>
        </Alert>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="First name" htmlFor="ep-first" error={shown("firstName")}>
          <Input
            id="ep-first"
            autoComplete="off"
            value={firstName}
            aria-invalid={Boolean(shown("firstName")) || undefined}
            onChange={(e) => setFirstName(e.target.value)}
          />
        </Field>
        <Field label="Last name" htmlFor="ep-last" error={shown("lastName")}>
          <Input
            id="ep-last"
            autoComplete="off"
            value={lastName}
            aria-invalid={Boolean(shown("lastName")) || undefined}
            onChange={(e) => setLastName(e.target.value)}
          />
        </Field>
      </div>

      <Field label="Phone" htmlFor="ep-phone">
        <PhoneInput
          id="ep-phone"
          value={phone}
          defaultCountry="IN"
          error={shown("phone")}
          onChange={(value, meta) => {
            setPhone(value);
            setPhoneValid(meta.isValid);
          }}
        />
      </Field>

      <Field label="Email" htmlFor="ep-email" error={shown("email")}>
        <Input
          id="ep-email"
          type="email"
          autoComplete="off"
          value={email}
          aria-invalid={Boolean(shown("email")) || undefined}
          onChange={(e) => setEmail(e.target.value)}
        />
      </Field>

      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Age" htmlFor="ep-age" error={shown("age")}>
          <Input
            id="ep-age"
            inputMode="numeric"
            autoComplete="off"
            value={age}
            aria-invalid={Boolean(shown("age")) || undefined}
            onChange={(e) => setAge(e.target.value.replace(/\D/g, ""))}
          />
        </Field>
        <Field label="Gender">
          <Select value={gender} onValueChange={setGender}>
            <SelectTrigger className="w-full">
              <SelectValue placeholder="Not set" />
            </SelectTrigger>
            <SelectContent>
              {GENDERS.map((g) => (
                <SelectItem key={g} value={g}>
                  {g}
                </SelectItem>
              ))}
              {/* A value the API already holds stays selectable, even if it isn't one of these. */}
              {gender && !(GENDERS as readonly string[]).includes(gender) ? (
                <SelectItem value={gender}>{gender}</SelectItem>
              ) : null}
            </SelectContent>
          </Select>
        </Field>
      </div>

      <DialogFooter>
        <Button
          type="button"
          variant="outline"
          disabled={update.isPending}
          onClick={() => onOpenChange(false)}
        >
          Cancel
        </Button>
        <Button type="submit" disabled={!changed || update.isPending}>
          {update.isPending ? <Spinner className="text-white" /> : null}
          {update.isPending ? "Saving…" : "Save changes"}
        </Button>
      </DialogFooter>
    </form>
  );
}
