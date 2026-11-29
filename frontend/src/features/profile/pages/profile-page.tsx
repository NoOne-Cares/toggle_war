import { useState } from "react";
import { LogOut } from "lucide-react";

import { useProfile } from "@/features/profile/hooks/use-profile";
import { ProfileHeader } from "@/features/profile/components/profile-header";
import { ProfileDetails } from "@/features/profile/components/profile-details";
import { ProfileForm } from "@/features/profile/components/profile-form";
import { useLogout } from "@/features/dashboard/hooks/use-logout";
import {
  Section,
  SettingsGroup,
  SettingsRow,
} from "@/features/dashboard/components/page";

import { ActivityIndicator } from "@/components/ui/activity-indicator";
import { Button } from "@/components/ui/button";

// The signed-in user's own profile, at /me. It only ever loads and edits the
// account the current session belongs to.
export default function ProfilePage() {
  const profile = useProfile();
  const logout = useLogout();
  const [editing, setEditing] = useState(false);

  if (profile.isLoading) {
    return (
      <div
        className="group-panel flex min-h-72 flex-col items-center justify-center gap-2 dark:bg-bg-light"
        aria-busy="true"
      >
        <ActivityIndicator className="size-6" label="Loading your profile" />
        <p className="text-sm text-contrast-medium">Loading your profile…</p>
      </div>
    );
  }

  if (profile.isError || !profile.data) {
    return (
      <div
        role="alert"
        className="group-panel flex min-h-72 flex-col items-center justify-center gap-2 p-6 text-center dark:bg-bg-light h-full"
      >
        <p className="text-sm font-semibold text-contrast-higher">
          Couldn&apos;t load your profile
        </p>
        <p className="text-sm text-contrast-medium">
          Check your connection and try again.
        </p>
        <Button variant="outline" size="sm" onClick={() => profile.refetch()}>
          Retry
        </Button>
      </div>
    );
  }

  const data = profile.data;

  return (
    <div className="flex flex-col gap-(--page-gap)">
      <ProfileHeader
        profile={data}
        action={
          editing ? null : (
            <Button
              size="sm"
              className="max-sm:w-full"
              onClick={() => setEditing(true)}
            >
              {/* <Pencil /> */}
              Edit profile
            </Button>
          )
        }
      />

      {editing ? (
        // Remount on each edit session so the form always starts from the saved profile.
        <ProfileForm profile={data} onDone={() => setEditing(false)} />
      ) : (
        <ProfileDetails profile={data} />
      )}

      <Section>
        <SettingsGroup>
          <SettingsRow
            label="Sign out"
            description="You'll need to sign in again to continue."
          >
            <Button variant="outline" size="sm" onClick={logout}>
              <LogOut />
              Sign out
            </Button>
          </SettingsRow>
        </SettingsGroup>
      </Section>
    </div>
  );
}
