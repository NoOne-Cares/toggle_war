import type { ReactNode } from "react";

import type { Profile } from "@/features/profile/api/profile-api";
import { roleLabel } from "@/features/users/lib/roles";
import { ProfileAvatar } from "@/features/profile/components/profile-avatar";

function initialsOf(name: string) {
  return name
    .replace(/^Dr\.?\s+/i, "")
    .split(" ")
    .filter(Boolean)
    .map((part) => part[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
}

interface ProfileHeaderProps {
  profile: Profile;
  action?: ReactNode;
}

// Who is signed in, at a glance, with the Edit action alongside.
export function ProfileHeader({ profile, action }: ProfileHeaderProps) {
  const roles = profile.roles.map(roleLabel).join(", ");

  return (
    <div className="group-panel flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:gap-5 sm:p-5 dark:bg-bg-light">
      <div className="flex min-w-0 flex-1 items-center gap-4">
        <ProfileAvatar
          profile={profile}
          initials={initialsOf(profile.displayName)}
        />
        <div className="min-w-0">
          <h2 className="truncate text-lead leading-tight font-semibold tracking-[-0.011em]">
            {profile.displayName}
          </h2>
          {profile.email ? (
            <p className="truncate text-sm text-contrast-medium">
              {profile.email}
            </p>
          ) : null}
          {roles ? (
            <p className="truncate text-xs text-contrast-medium">{roles}</p>
          ) : null}
        </div>
      </div>
      {action ? <div className="shrink-0 max-sm:w-full">{action}</div> : null}
    </div>
  );
}
