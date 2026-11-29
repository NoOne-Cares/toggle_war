import { useEffect } from "react";
import { Navigate, Outlet, useLocation } from "react-router-dom";
import { isAxiosError } from "axios";

import { authApi } from "@/features/auth/api/auth-api";
import {
  clearTokens,
  getHomePath,
  getPrimaryRole,
  hasSession,
  isOrgAdmin,
  returnPath,
} from "@/features/auth/lib/session";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import {
  clearCredentials,
  retrySession,
  sessionUnreachable,
  setCredentials,
} from "@/store/slices/auth-slice";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import type { Role } from "@/types/role";

/** Restores the user from /auth/me when a session cookie exists. */
function useSessionBootstrap() {
  const dispatch = useAppDispatch();
  const status = useAppSelector((s) => s.auth.status);

  useEffect(() => {
    if (status !== "idle") return;
    if (!hasSession()) {
      dispatch(clearCredentials());
      return;
    }
    authApi
      .me()
      .then((user) => dispatch(setCredentials({ user })))
      .catch((error) => {
        // Only a definite answer from the server ends the session. Offline or
        // a server error keeps it, so a retry can pick up where it left off.
        const status = isAxiosError(error) ? error.response?.status : undefined;
        if (status === undefined || status >= 500) {
          dispatch(sessionUnreachable());
          return;
        }
        clearTokens();
        dispatch(clearCredentials());
      });
  }, [status, dispatch]);

  return status;
}

function FullPageSpinner() {
  return (
    <div className="flex h-screen items-center justify-center">
      <Spinner className="size-6" />
    </div>
  );
}

function Unreachable() {
  const dispatch = useAppDispatch();
  return (
    <div className="flex h-screen flex-col items-center justify-center gap-3 p-4 text-center">
      <p className="font-semibold text-contrast-higher">
        Can&apos;t reach Predent
      </p>
      <p className="max-w-xs text-sm text-contrast-medium">
        Check your connection. You&apos;re still signed in.
      </p>
      <Button onClick={() => dispatch(retrySession())}>Try again</Button>
    </div>
  );
}

export function RequireAuth({ role }: { role?: Role }) {
  const status = useSessionBootstrap();
  const user = useAppSelector((s) => s.auth.user);
  const location = useLocation();

  if (status === "idle") return <FullPageSpinner />;
  if (status === "unreachable") return <Unreachable />;
  if (status === "unauthenticated" || !user) {
    return <Navigate to="/auth/login" replace state={{ from: location }} />;
  }
  if (role && getPrimaryRole(user) !== role) {
    return <Navigate to={getHomePath(user)} replace />;
  }
  return <Outlet />;
}

/** Keeps signed-in users out of the login/register pages. */
export function GuestOnly() {
  const status = useSessionBootstrap();
  const user = useAppSelector((s) => s.auth.user);
  const location = useLocation();

  if (status === "idle") return <FullPageSpinner />;
  // Verify-email and invite acceptance run mid-flow and must stay reachable.
  const exempt = /\/(verify-email|accept-invite)$/.test(location.pathname);
  if (status === "authenticated" && user && !exempt) {
    // Signing in re-renders this guard before the login page's own navigate()
    // lands, so it must honour the page that sent the user to sign in too.
    return <Navigate to={returnPath(location.state) ?? getHomePath(user)} replace />;
  }
  return <Outlet />;
}

/** Inside /me: organization settings are for Org Admins; everyone else goes back to Profile. */
export function RequireOrgAdmin() {
  const user = useAppSelector((s) => s.auth.user);
  if (!isOrgAdmin(user)) return <Navigate to="/me" replace />;
  return <Outlet />;
}
