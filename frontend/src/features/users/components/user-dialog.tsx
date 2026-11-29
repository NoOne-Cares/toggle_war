import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { apiErrorText } from "@/features/appointments/lib/api-error";
import {
  usersApi,
  type OrgUser,
  type RolePayload,
} from "@/features/users/api/users-api";
import {
  ADMIN_ROLE,
  DENTAL_DEPARTMENTS,
  DENTIST_COLORS,
  DENTIST_ROLE,
  ROLE_OPTIONS,
  roleLabel,
  roleLabels,
  type ApiRole,
} from "@/features/users/lib/roles";
import { ColorPicker } from "@/features/profile/components/color-picker";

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
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";

interface UserDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  // Present when editing an existing user's role; absent when inviting.
  user?: OrgUser;
  // True when someone else already holds the single Admin role.
  adminTaken: boolean;
  takenColors: string[];
}

export function UserDialog(props: UserDialogProps) {
  // The form mounts only while open, so it always starts from current data.
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent className="sm:max-w-100">
        {props.open ? <UserForm {...props} /> : null}
      </DialogContent>
    </Dialog>
  );
}

function initialRole(user?: OrgUser): ApiRole {
  const roles = user?.roles ?? [];
  if (roles.includes(ADMIN_ROLE) || roles.includes("Clinic Admin"))
    return ADMIN_ROLE;
  return ROLE_OPTIONS.find((r) => roles.includes(r.api))?.api ?? "Staff";
}

function UserForm({
  onOpenChange,
  user,
  adminTaken,
  takenColors,
}: UserDialogProps) {
  const queryClient = useQueryClient();
  const isEdit = Boolean(user);
  const [email, setEmail] = useState(user?.email ?? "");
  const [role, setRole] = useState<ApiRole>(initialRole(user));
  const [department, setDepartment] = useState(user?.department ?? "");
  const [registrationNumber, setRegistrationNumber] = useState(
    user?.registrationNumber ?? "",
  );
  const [chosenColor, setColorCode] = useState<string | null>(null);
  // Until one is picked: the dentist's own colour, else the first free one.
  // Derived, not stored, so it follows the team list if that loads after the
  // dialog opened (a taken default would only come back as a 409).
  const colorCode =
    chosenColor ??
    user?.colorCode ??
    DENTIST_COLORS.find((c) => !takenColors.includes(c.toUpperCase())) ??
    DENTIST_COLORS[0];
  const [error, setError] = useState<string | null>(null);

  const isDentist = role === DENTIST_ROLE;
  const doctorFields = {
    department,
    registrationNumber: registrationNumber.trim(),
    colorCode,
  };
  // PATCH /users/{id}/role replaces every role the user holds, so keeping the
  // same role must not go through it: an owner who is Admin and Dentist would
  // silently lose the Dentist role. Only a dentist's details can then change,
  // and those have their own endpoint.
  const roleChanged = !user || role !== initialRole(user);
  const detailsChanged =
    isDentist &&
    (department !== (user?.department ?? "") ||
      doctorFields.registrationNumber !== (user?.registrationNumber ?? "") ||
      colorCode.toUpperCase() !== (user?.colorCode ?? "").toUpperCase());
  const dropsRoles =
    isEdit && roleChanged && (user?.roles.length ?? 0) > 1;

  const canSubmit =
    (isEdit ? roleChanged || detailsChanged : /^\S+@\S+\.\S+$/.test(email)) &&
    (!isDentist || Boolean(department && doctorFields.registrationNumber));

  const mutation = useMutation({
    mutationFn: () => {
      const payload: RolePayload = {
        role,
        ...(isDentist ? doctorFields : {}),
      };
      if (!user) return usersApi.invite({ email: email.trim(), ...payload });
      return roleChanged
        ? usersApi.changeRole(user.id, payload)
        : usersApi.updateDoctorProfile(user.id, doctorFields);
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["users"] }),
        queryClient.invalidateQueries({ queryKey: ["invites"] }),
      ]);
      toast.success(
        !isEdit
          ? `Invitation sent to ${email}`
          : roleChanged
            ? "Role updated"
            : "Dentist details updated",
      );
      onOpenChange(false);
    },
    onError: (e) =>
      setError(
        apiErrorText(
          e,
          isEdit ? "Couldn't update the role" : "Couldn't send the invitation",
        ),
      ),
  });

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    mutation.mutate();
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-5">
      <DialogHeader>
        <DialogTitle>{isEdit ? "Change role" : "Invite user"}</DialogTitle>
        <DialogDescription>
          {isEdit
            ? `Update what ${user?.displayName} can do in the clinic.`
            : "They'll get an email to set up their account."}
        </DialogDescription>
      </DialogHeader>

      {error ? (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : null}

      {isEdit ? null : (
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="invite-email">Email</Label>
          <Input
            id="invite-email"
            type="email"
            autoComplete="off"
            placeholder="name@clinic.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </div>
      )}

      <div className="flex flex-col gap-1.5">
        <Label>Role</Label>
        <Select value={role} onValueChange={(v) => setRole(v as ApiRole)}>
          <SelectTrigger className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {ROLE_OPTIONS.map((r) => {
              const blocked = r.api === ADMIN_ROLE && adminTaken;
              return (
                <SelectItem key={r.api} value={r.api} disabled={blocked}>
                  {r.label}
                </SelectItem>
              );
            })}
          </SelectContent>
        </Select>
        {adminTaken ? (
          <p className="text-xs text-contrast-medium">
            A clinic can only have one Admin.
          </p>
        ) : null}
        {dropsRoles ? (
          <p className="text-xs text-warning-darker dark:text-warning">
            {user?.firstName} currently holds{" "}
            {roleLabels(user?.roles ?? []).join(" and ")}. Saving replaces all of
            them with {roleLabel(role)}.
          </p>
        ) : null}
      </div>

      {isDentist ? (
        <div className="flex flex-col gap-5 animate-in fade-in-0 slide-in-from-top-1 duration-300 [animation-timing-function:var(--ease-apple)]">
          {user ? (
            <p className="-mb-2 text-xs font-medium text-contrast-higher">
              Dr. {user.firstName} {user.lastName}
            </p>
          ) : null}

          <div className="flex flex-col gap-1.5">
            <Label>Dental department</Label>
            <Select value={department} onValueChange={setDepartment}>
              <SelectTrigger className="w-full">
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
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="reg-number">Registration number</Label>
            <Input
              id="reg-number"
              autoComplete="off"
              value={registrationNumber}
              onChange={(e) => setRegistrationNumber(e.target.value)}
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="calendar-colour">Calendar colour</Label>
            <ColorPicker
              id="calendar-colour"
              value={colorCode}
              onChange={setColorCode}
              disabledColors={takenColors.filter(
                (c) => c !== user?.colorCode?.toUpperCase(),
              )}
            />
          </div>
        </div>
      ) : null}

      <DialogFooter>
        <Button
          type="button"
          variant="outline"
          onClick={() => onOpenChange(false)}
        >
          Cancel
        </Button>
        <Button type="submit" disabled={!canSubmit || mutation.isPending}>
          {/* The spinner defaults to the accent colour, which vanishes on the accent button. */}
          {mutation.isPending ? <Spinner className="text-white" /> : null}
          {mutation.isPending
            ? isEdit
              ? "Saving…"
              : "Sending…"
            : isEdit
              ? "Save"
              : "Send invite"}
        </Button>
      </DialogFooter>
    </form>
  );
}
