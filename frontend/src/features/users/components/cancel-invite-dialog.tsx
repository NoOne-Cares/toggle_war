import { useMutation, useQueryClient } from "@tanstack/react-query";
import { isAxiosError } from "axios";
import { toast } from "sonner";

import { usersApi, type PendingInvite } from "@/features/users/api/users-api";
import { getApiErrorMessage } from "@/features/auth/lib/session";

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

interface CancelInviteDialogProps {
  /** The invite to cancel; the dialog is open while this is set. */
  invite: PendingInvite | null;
  onOpenChange: (open: boolean) => void;
}

// Confirms, then revokes a pending invite (DELETE /invites/{id}). Cancelling is
// permanent: the person would need a fresh invitation to join.
export function CancelInviteDialog({
  invite,
  onOpenChange,
}: CancelInviteDialogProps) {
  const queryClient = useQueryClient();

  const cancel = useMutation({
    mutationFn: (id: string) => usersApi.cancelInvite(id),
    onSuccess: () => {
      toast.success("Invitation cancelled");
      onOpenChange(false);
    },
    onError: (error) => {
      const status = isAxiosError(error) ? error.response?.status : undefined;
      // 404 / 409: it was already accepted, expired or revoked. The list is stale, not the action.
      toast.error(
        status === 404 || status === 409
          ? "This invitation is no longer pending."
          : isAxiosError(error) && !error.response
            ? "Can't reach the server. Check your connection and try again."
            : getApiErrorMessage(error, "Couldn't cancel the invitation."),
      );
      if (status === 404 || status === 409) onOpenChange(false);
    },
    // Whatever happened, the pending list and the user list may have changed.
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ["invites"] });
      queryClient.invalidateQueries({ queryKey: ["users"] });
    },
  });

  return (
    <AlertDialog
      open={Boolean(invite)}
      // Not dismissable mid-request, so the result is never lost.
      onOpenChange={(open) => {
        if (!cancel.isPending) onOpenChange(open);
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Cancel this invitation?</AlertDialogTitle>
          <AlertDialogDescription>
            <span className="break-all font-medium text-contrast-higher">
              {invite?.email}
            </span>{" "}
            won&apos;t be able to join with this invitation. You can send them a
            new one later.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={cancel.isPending}>
            Keep invitation
          </AlertDialogCancel>
          <button
            type="button"
            disabled={cancel.isPending}
            onClick={() => invite && cancel.mutate(invite.id)}
            className={cn(buttonVariants({ variant: "destructive" }))}
          >
            {cancel.isPending ? <Spinner className="text-white" /> : null}
            {cancel.isPending ? "Cancelling…" : "Cancel invitation"}
          </button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
