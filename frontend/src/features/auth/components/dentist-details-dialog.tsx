import { useState } from "react";

import {
  dentistDetailsSchema,
  type DentistDetails,
} from "@/features/auth/schemas";
import { ColorPicker } from "@/features/profile/components/color-picker";
import { DENTAL_DEPARTMENTS, DENTIST_COLORS } from "@/features/users/lib/roles";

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
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

interface DentistDetailsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Pre-fills the form when editing details already entered. */
  initial?: DentistDetails;
  onSave: (details: DentistDetails) => void;
}

type Errors = Partial<Record<keyof DentistDetails, string>>;

// A small dialog for a clinic owner who is also a dentist. It deliberately is not
// a <form>: it sits inside the registration form, and a nested submit would
// bubble up and submit that one.
export function DentistDetailsDialog({
  open,
  onOpenChange,
  initial,
  onSave,
}: DentistDetailsDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-100">
        {/* Mounted only while open, so it always starts from the saved details. */}
        {open ? (
          <Details
            initial={initial}
            onCancel={() => onOpenChange(false)}
            onSave={(details) => {
              onSave(details);
              onOpenChange(false);
            }}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

function Details({
  initial,
  onCancel,
  onSave,
}: {
  initial?: DentistDetails;
  onCancel: () => void;
  onSave: (details: DentistDetails) => void;
}) {
  const [department, setDepartment] = useState(initial?.department ?? "");
  const [registrationNumber, setRegistrationNumber] = useState(
    initial?.registrationNumber ?? "",
  );
  const [colorCode, setColorCode] = useState(
    initial?.colorCode ?? DENTIST_COLORS[0],
  );
  const [errors, setErrors] = useState<Errors>({});

  const save = () => {
    const result = dentistDetailsSchema.safeParse({
      department,
      registrationNumber,
      colorCode,
    });
    if (!result.success) {
      const next: Errors = {};
      for (const issue of result.error.issues) {
        const key = issue.path[0] as keyof DentistDetails;
        next[key] ??= issue.message;
      }
      setErrors(next);
      return;
    }
    onSave(result.data);
  };

  return (
    <div className="flex flex-col gap-5">
      <DialogHeader>
        <DialogTitle>Your dentist details</DialogTitle>
        <DialogDescription>
          We&apos;ll add the dentist role to your account, alongside clinic
          admin.
        </DialogDescription>
      </DialogHeader>

      <div className="flex flex-col gap-4">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="dentist-department">Dental department</Label>
          <Select
            value={department}
            onValueChange={(value) => {
              setDepartment(value);
              setErrors((e) => ({ ...e, department: undefined }));
            }}
          >
            <SelectTrigger
              id="dentist-department"
              className="w-full"
              aria-invalid={Boolean(errors.department)}
              aria-describedby={
                errors.department ? "dentist-department-error" : undefined
              }
            >
              <SelectValue placeholder="Select a department" />
            </SelectTrigger>
            <SelectContent>
              {DENTAL_DEPARTMENTS.map((d) => (
                <SelectItem key={d} value={d}>
                  {d}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {errors.department ? (
            <p
              id="dentist-department-error"
              className="text-sm text-destructive"
            >
              {errors.department}
            </p>
          ) : null}
        </div>

        <div className="flex flex-col gap-1.5">
          <Label htmlFor="dentist-registration">Registration number</Label>
          <Input
            id="dentist-registration"
            autoComplete="off"
            maxLength={50}
            placeholder="e.g. DCI-12345"
            value={registrationNumber}
            aria-invalid={Boolean(errors.registrationNumber)}
            aria-describedby={
              errors.registrationNumber
                ? "dentist-registration-error"
                : undefined
            }
            onChange={(e) => {
              setRegistrationNumber(e.target.value);
              setErrors((prev) => ({ ...prev, registrationNumber: undefined }));
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault(); // never submit the registration form behind
                save();
              }
            }}
          />
          {errors.registrationNumber ? (
            <p
              id="dentist-registration-error"
              className="text-sm text-destructive"
            >
              {errors.registrationNumber}
            </p>
          ) : null}
        </div>

        <div className="flex flex-col gap-1.5">
          <Label>Calendar colour</Label>
          <ColorPicker
            value={colorCode}
            onChange={(value) => {
              setColorCode(value);
              setErrors((prev) => ({ ...prev, colorCode: undefined }));
            }}
          />
          <p className="text-xs text-contrast-medium">
            Shown on your appointments calendar.
          </p>
          {errors.colorCode ? (
            <p className="text-sm text-destructive">{errors.colorCode}</p>
          ) : null}
        </div>
      </div>

      <DialogFooter>
        <Button type="button" variant="outline" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="button" onClick={save}>
          Save details
        </Button>
      </DialogFooter>
    </div>
  );
}
