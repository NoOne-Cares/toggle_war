import { getPrimaryRole } from "@/features/auth/lib/session";
import { DashboardLayout } from "@/features/dashboard/components/dashboard-layout";
import { useAppSelector } from "@/store/hooks";

// /me is shared by every role, so the dashboard around it (sidebar, toolbar) is
// built for whichever role the signed-in user holds.
export function MeLayout() {
  const user = useAppSelector((s) => s.auth.user);
  // RequireAuth guarantees a user before this renders.
  return <DashboardLayout role={getPrimaryRole(user ?? { roles: [] })} />;
}
