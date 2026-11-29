import { Navigate, useLocation } from "react-router-dom";

/**
 * The API emails invites as `<APP_URL>/invites/accept?token=…`; the form lives
 * under /auth. Carries the token across.
 */
export function InviteLinkRedirect() {
  const { search } = useLocation();
  return <Navigate to={`/auth/accept-invite${search}`} replace />;
}
