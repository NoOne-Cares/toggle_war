import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { apiErrorText } from "@/features/appointments/lib/api-error";
import { usersApi, type OrgUser } from "@/features/users/api/users-api";

import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { buttonVariants } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/utils/cn";

interface RemoveUserDialogProps {
  /** The user to remove; the dialog is open while this is set. */
  user: OrgUser | null;
  onOpenChange: (open: boolean) => void;
}

// Confirms, then removes a team member (DELETE /users/{id}, Org Admin). The API
// soft-deletes them and signs them out everywhere; their records stay.
export function RemoveUserDialog({ user, onOpenChange }: RemoveUserDialogProps) {
  const queryClient = useQueryClient();

  const remove = useMutation({
    mutationFn: (id: string) => usersApi.remove(id),
    onSuccess: () => {
      toast.success(`${user?.displayName ?? "User"} was removed`);
      onOpenChange(false);
    },
    onError: (error) =>
      toast.error(apiErrorText(error, "Couldn't remove this user.")),
    // Doctors feed the calendar, so its dentist list is refreshed too.
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ["users"] });
    },
  });

  return (
    <AlertDialog
      open={Boolean(user)}
      // Not dismissable mid-request, so the result is never lost.
      onOpenChange={(open) => {
        if (!remove.isPending) onOpenChange(open);
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Remove {user?.displayName}?</AlertDialogTitle>
          <AlertDialogDescription>
            They&apos;ll be signed out and can no longer access the clinic.
            Appointments and records they worked on are kept.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={remove.isPending}>
            Keep user
          </AlertDialogCancel>
          <button
            type="button"
            disabled={remove.isPending}
            onClick={() => user && remove.mutate(user.id)}
            className={cn(buttonVariants({ variant: "destructive" }))}
          >
            {remove.isPending ? <Spinner className="text-white" /> : null}
            {remove.isPending ? "Removing…" : "Remove user"}
          </button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
