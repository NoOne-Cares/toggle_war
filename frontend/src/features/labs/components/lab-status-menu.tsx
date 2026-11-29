import { useState } from "react";
import { MoreHorizontal } from "lucide-react";
import { toast } from "sonner";

import { parseApiError } from "@/features/appointments/lib/api-error";
import { labsApi, type LabCase, type LabCaseStatus } from "@/features/labs/api/labs-api";
import { useLabViewer, useRefreshLabs } from "@/features/labs/hooks/use-labs";
import { MOVE_LABEL, STATUS_META, movesFor } from "@/features/labs/lib/labs";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";

/**
 * The ⋯ at the end of a case's row: open it, or move it on. The menu offers only the
 * moves this person may make next (the API's own rules). Cancelling asks why, as the
 * API requires.
 */
export function LabCaseMenu({
  c,
  onOpenCase,
}: {
  c: LabCase;
  /** Opens the case: its details, and what a menu can't do (assigning a lab). */
  onOpenCase?: () => void;
}) {
  const viewer = useLabViewer();
  const refresh = useRefreshLabs();
  const [moving, setMoving] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const moves = movesFor(c, viewer);
  const forward = moves.filter((m) => m !== "cancelled");
  // An ordered case can only be sent once a lab is assigned; say so, and offer the way there.
  const needsLab = viewer.isAdmin && c.status === "ordered" && !c.labId;

  const move = async (to: LabCaseStatus, note?: string) => {
    setMoving(true);
    try {
      await labsApi.changeStatus(c.id, to, note);
      toast.success(`${c.caseNumber}: ${STATUS_META[to].label}`);
      setCancelling(false);
    } catch (e) {
      toast.error(parseApiError(e, "Couldn't change the status.").message);
    } finally {
      await refresh();
      setMoving(false);
    }
  };

  if (moves.length === 0 && !needsLab && !onOpenCase) return null;

  return (
    // The row or card behind opens the case; the menu keeps its clicks and keys to itself.
    <span
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => e.stopPropagation()}
      className="inline-flex"
    >
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            disabled={moving}
            aria-label={`Actions for ${c.caseNumber}`}
            className="grid size-8 place-items-center rounded-full text-contrast-medium outline-none transition-[background-color,color,transform] duration-100 ease-apple hover:bg-contrast-higher/[0.06] hover:text-contrast-higher focus-visible:ring-2 focus-visible:ring-primary/50 active:scale-90 data-[state=open]:bg-contrast-higher/[0.08] data-[state=open]:text-contrast-higher"
          >
            {moving ? <Spinner className="size-4" /> : <MoreHorizontal aria-hidden className="size-4" />}
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="min-w-52">
          {onOpenCase ? (
            <DropdownMenuItem onSelect={onOpenCase}>Open case</DropdownMenuItem>
          ) : null}
          {forward.length || needsLab ? (
            <>
              {onOpenCase ? <DropdownMenuSeparator /> : null}
              <DropdownMenuLabel className="text-xs font-normal text-contrast-medium">
                Move to
              </DropdownMenuLabel>
            </>
          ) : null}
          {forward.map((to) => (
            <DropdownMenuItem key={to} onSelect={() => move(to)}>
              <span
                aria-hidden
                className="size-2 shrink-0 rounded-full"
                style={{ backgroundColor: STATUS_META[to].color }}
              />
              {MOVE_LABEL[to]}
            </DropdownMenuItem>
          ))}
          {needsLab && onOpenCase ? (
            <DropdownMenuItem onSelect={onOpenCase}>
              <span aria-hidden className="size-2 shrink-0 rounded-full border border-contrast-low" />
              Assign a lab to send it…
            </DropdownMenuItem>
          ) : null}
          {moves.includes("cancelled") ? (
            <>
              {forward.length || needsLab || onOpenCase ? <DropdownMenuSeparator /> : null}
              <DropdownMenuItem variant="destructive" onSelect={() => setCancelling(true)}>
                Cancel case…
              </DropdownMenuItem>
            </>
          ) : null}
        </DropdownMenuContent>
      </DropdownMenu>
      <CancelDialog
        open={cancelling}
        onOpenChange={setCancelling}
        caseNumber={c.caseNumber}
        busy={moving}
        onConfirm={(reason) => move("cancelled", reason)}
      />
    </span>
  );
}

function CancelDialog({
  open,
  onOpenChange,
  caseNumber,
  busy,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  caseNumber: string;
  busy: boolean;
  onConfirm: (reason: string) => void;
}) {
  const [reason, setReason] = useState("");
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        onOpenChange(next);
        if (!next) setReason("");
      }}
    >
      <DialogContent className="sm:max-w-[26rem]">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            e.stopPropagation();
            if (reason.trim()) onConfirm(reason.trim());
          }}
          className="flex flex-col gap-4"
        >
          <DialogHeader>
            <DialogTitle>Cancel {caseNumber}?</DialogTitle>
            <DialogDescription>A cancelled case can't be reopened. Say why, for the record.</DialogDescription>
          </DialogHeader>
          <Textarea
            autoFocus
            aria-label="Why it's cancelled"
            placeholder="e.g. Patient chose a different treatment"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            rows={3}
          />
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={() => onOpenChange(false)} disabled={busy}>
              Keep it
            </Button>
            <Button type="submit" variant="destructive" disabled={!reason.trim() || busy}>
              {busy ? <Spinner className="text-white" /> : null}
              Cancel case
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
