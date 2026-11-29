import { Outlet } from "react-router-dom";

import { Page } from "@/features/dashboard/components/page";
import { SettingsTabs } from "@/features/settings/components/settings-tabs";

// The shell for everything under /me: one title, one tab bar, and the current
// tab's page below it.
export function SettingsLayout() {
  return (
    <Page
      title="Settings"
      description="Manage your profile and how Predent looks on this device."
    >
      <SettingsTabs />
      <Outlet />
    </Page>
  );
}
