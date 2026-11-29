import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { MoreHorizontal, UserPlus, Users } from "lucide-react";

import { Page } from "@/features/dashboard/components/page";
import {
  usersApi,
  type OrgUser,
  type PendingInvite,
} from "@/features/users/api/users-api";
import { CancelInviteDialog } from "@/features/users/components/cancel-invite-dialog";
import { RemoveUserDialog } from "@/features/users/components/remove-user-dialog";
import { UserDialog } from "@/features/users/components/user-dialog";
import { isOrgAdmin } from "@/features/auth/lib/session";
import { useAppSelector } from "@/store/hooks";
import {
  ADMIN_ROLE,
  DENTIST_ROLE,
  roleLabels,
} from "@/features/users/lib/roles";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { ActivityIndicator } from "@/components/ui/activity-indicator";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

type Row = {
  key: string;
  name: string;
  email: string | null;
  roles: string[];
  department: string | null;
  status: "active" | "invited" | "disabled";
  user?: OrgUser;
  invite?: PendingInvite;
};

// Plain text, lightly tinted: no pills.
const statusText = {
  active: { label: "Active", className: "text-success-dark dark:text-success" },
  invited: {
    label: "Invited",
    className: "text-warning-darker dark:text-warning",
  },
  disabled: { label: "Disabled", className: "text-contrast-medium" },
} as const;

// The header and the body are separate tables so only the body scrolls
// vertically. Both use these column widths, so they stay aligned.
const columns = (
  <colgroup>
    <col className="w-14" />
    <col />
    <col className="w-[20%]" />
    <col className="w-[20%]" />
    <col className="w-16" />
  </colgroup>
);

// One full-width row that holds a loading / error / empty state inside the body.
function StateRow({ children }: { children: React.ReactNode }) {
  return (
    <TableRow className="border-0 hover:bg-transparent">
      <TableCell colSpan={5} className="h-72 whitespace-normal">
        {/* Pinned to the visible width, so the state stays centred while the table scrolls sideways */}
        <div className="sticky left-0 flex w-[100cqw] flex-col items-center justify-center gap-2 text-center">
          {children}
        </div>
      </TableCell>
    </TableRow>
  );
}

const isAdminRole = (r: string) => r === ADMIN_ROLE || r === "Clinic Admin";

function userName(u: OrgUser) {
  const base = u.displayName || `${u.firstName} ${u.lastName}`.trim();
  return u.roles.includes(DENTIST_ROLE) && !base.startsWith("Dr.")
    ? `Dr. ${base}`
    : base;
}

export default function UsersPage() {
  const users = useQuery({ queryKey: ["users"], queryFn: usersApi.list });
  const me = useAppSelector((s) => s.auth.user);
  // Inviting, role changes and removals are Org Admin only (a Clinic Admin
  // gets 403 on each), so anyone else sees the team read-only.
  const canManage = isOrgAdmin(me);
  const invites = useQuery({
    queryKey: ["invites"],
    queryFn: usersApi.listInvites,
    enabled: canManage,
  });

  const [dialog, setDialog] = useState<{ open: boolean; user?: OrgUser }>({
    open: false,
  });

  const [cancelling, setCancelling] = useState<PendingInvite | null>(null);
  const [removing, setRemoving] = useState<OrgUser | null>(null);

  const rows = useMemo<Row[]>(() => {
    const userRows: Row[] = (users.data ?? []).map((u) => ({
      key: u.id,
      name: userName(u),
      email: u.email,
      roles: u.roles,
      department: u.department,
      status: u.status,
      user: u,
    }));
    const known = new Set(userRows.map((r) => r.email?.toLowerCase()));
    const inviteRows: Row[] = (invites.data ?? [])
      .filter((i) => !known.has(i.email.toLowerCase()))
      .map((i) => ({
        key: `invite-${i.id}`,
        name: i.email,
        email: i.email,
        roles: i.role ? [i.role] : [],
        department: i.department ?? null,
        status: "invited",
        invite: i,
      }));
    return [...userRows, ...inviteRows];
  }, [users.data, invites.data]);

  // Only one Admin may exist; a pending Admin invite counts too.
  const adminTaken = rows.some(
    (r) => r.user?.id !== dialog.user?.id && r.roles.some(isAdminRole),
  );

  const takenColors = (users.data ?? [])
    .filter((u) => u.id !== dialog.user?.id && u.colorCode)
    .map((u) => u.colorCode!.toUpperCase());

  const loading = users.isLoading || invites.isLoading;

  return (
    <Page
      fill
      title="Users"
      description="Invite people to your clinic and manage their roles."
      actions={
        canManage ? (
          <Button size="sm" onClick={() => setDialog({ open: true })}>
            <UserPlus />
            Invite user
          </Button>
        ) : null
      }
    >
      {/* One panel. Sideways scrolling moves header and body together; only the body scrolls vertically. */}
      <div className="group-panel min-h-80 flex-1 overflow-x-auto overflow-y-hidden overscroll-x-contain @container dark:bg-bg-light">
        <div className="flex h-full min-w-160 flex-col">
          <div className="shrink-0 overflow-y-hidden shadow-[inset_0_-0.0625rem_0_var(--color-border)]">
            <Table
              className="table-fixed"
              containerClassName="overflow-visible"
            >
              {columns}
              <TableHeader className="[&_tr]:border-0">
                <TableRow className="hover:bg-transparent">
                  <TableHead className="pl-4">Sl</TableHead>
                  <TableHead>Name</TableHead>
                  <TableHead>Role</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="pr-4" />
                </TableRow>
              </TableHeader>
            </Table>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto overscroll-y-contain">
            <Table
              className="table-fixed"
              containerClassName="overflow-visible"
            >
              {columns}
              <TableBody>
                {loading ? (
                  <StateRow>
                    <ActivityIndicator
                      className="size-6"
                      label="Loading users"
                    />
                    <p className="text-sm text-contrast-medium">
                      Loading users…
                    </p>
                  </StateRow>
                ) : users.isError ? (
                  <StateRow>
                    <p className="text-sm font-semibold text-contrast-higher">
                      Couldn&apos;t load users
                    </p>
                    <p className="text-sm text-contrast-medium">
                      Check your connection and try again.
                    </p>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => users.refetch()}
                    >
                      Retry
                    </Button>
                  </StateRow>
                ) : rows.length === 0 ? (
                  <StateRow>
                    <div className="grid size-12 place-items-center rounded-xl bg-contrast-higher/6 text-contrast-medium">
                      <Users className="size-6" strokeWidth={1.6} />
                    </div>
                    <p className="text-lead font-semibold tracking-[-0.011em] text-contrast-higher">
                      No users yet
                    </p>
                    <p className="text-sm text-contrast-medium">
                      Invite your first team member to get started.
                    </p>
                  </StateRow>
                ) : (
                  rows.map((row, index) => {
                    const status = statusText[row.status];
                    return (
                      <TableRow key={row.key}>
                        <TableCell className="pl-4 text-contrast-medium tabular-nums">
                          {index + 1}
                        </TableCell>
                        <TableCell>
                          <p className="text-sm text-contrast-higher">
                            {row.name}
                            {row.roles.includes(DENTIST_ROLE) &&
                            row.department ? (
                              <span className="text-primary">
                                {" "}
                                ({row.department})
                              </span>
                            ) : null}
                          </p>
                          {row.email && row.email !== row.name ? (
                            <p className="text-xs text-contrast-medium">
                              {row.email}
                            </p>
                          ) : null}
                        </TableCell>
                        <TableCell>
                          <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm text-contrast-higher">
                            {row.roles.length ? (
                              roleLabels(row.roles).join(", ")
                            ) : (
                              <span className="text-contrast-medium">—</span>
                            )}
                            {/* A dentist's calendar colour, as a swatch */}
                            {row.roles.includes(DENTIST_ROLE) &&
                            row.user?.colorCode ? (
                              <span
                                role="img"
                                aria-label="Calendar colour"
                                title={`Calendar colour ${row.user.colorCode.toUpperCase()}`}
                                className="size-2.5 shrink-0 rounded-full shadow-[inset_0_0_0_0.0625rem_hsl(0_0%_0%/0.14)]"
                                style={{ backgroundColor: row.user.colorCode }}
                              />
                            ) : null}
                          </span>
                        </TableCell>
                        <TableCell>
                          <span
                            className={`text-sm font-medium ${status.className}`}
                          >
                            {status.label}
                          </span>
                          {row.status === "invited" && row.invite?.expiresAt ? (
                            <p className="mt-0.5 text-2xs text-contrast-medium">
                              Expires{" "}
                              {new Date(
                                row.invite.expiresAt,
                              ).toLocaleDateString()}
                            </p>
                          ) : null}
                        </TableCell>
                        <TableCell className="pr-3">
                          <div className="flex justify-end">
                            {!canManage ? null : row.user ? (
                              <DropdownMenu>
                                <DropdownMenuTrigger asChild>
                                  <Button
                                    variant="ghost"
                                    size="icon"
                                    aria-label={`Actions for ${row.name}`}
                                  >
                                    <MoreHorizontal />
                                  </Button>
                                </DropdownMenuTrigger>
                                <DropdownMenuContent align="end">
                                  <DropdownMenuItem
                                    onSelect={() =>
                                      setDialog({ open: true, user: row.user })
                                    }
                                  >
                                    Change role
                                  </DropdownMenuItem>
                                  {/* Nobody can remove their own account. */}
                                  {row.user.id !== me?.id ? (
                                    <DropdownMenuItem
                                      variant="destructive"
                                      onSelect={() => setRemoving(row.user!)}
                                    >
                                      Remove from clinic
                                    </DropdownMenuItem>
                                  ) : null}
                                </DropdownMenuContent>
                              </DropdownMenu>
                            ) : row.invite ? (
                              <DropdownMenu>
                                <DropdownMenuTrigger asChild>
                                  <Button
                                    variant="ghost"
                                    size="icon"
                                    aria-label={`Actions for ${row.name}`}
                                  >
                                    <MoreHorizontal />
                                  </Button>
                                </DropdownMenuTrigger>
                                <DropdownMenuContent align="end">
                                  <DropdownMenuItem
                                    variant="destructive"
                                    onSelect={() => setCancelling(row.invite!)}
                                  >
                                    Cancel invitation
                                  </DropdownMenuItem>
                                </DropdownMenuContent>
                              </DropdownMenu>
                            ) : null}
                          </div>
                        </TableCell>
                      </TableRow>
                    );
                  })
                )}
              </TableBody>
            </Table>
          </div>
        </div>
      </div>

      <CancelInviteDialog
        invite={cancelling}
        onOpenChange={(open) => {
          if (!open) setCancelling(null);
        }}
      />

      <RemoveUserDialog
        user={removing}
        onOpenChange={(open) => {
          if (!open) setRemoving(null);
        }}
      />

      <UserDialog
        open={dialog.open}
        onOpenChange={(open) => setDialog((d) => ({ ...d, open }))}
        user={dialog.user}
        adminTaken={adminTaken}
        takenColors={takenColors}
      />
    </Page>
  );
}
