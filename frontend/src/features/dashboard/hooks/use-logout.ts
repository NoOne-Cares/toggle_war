import { useNavigate } from "react-router-dom";

import { authApi } from "@/features/auth/api/auth-api";
import { clearTokens, getRefreshToken } from "@/features/auth/lib/session";
import { useAppDispatch } from "@/store/hooks";
import { clearCredentials } from "@/store/slices/auth-slice";

export function useLogout() {
  const navigate = useNavigate();
  const dispatch = useAppDispatch();

  return async () => {
    const refreshToken = getRefreshToken();
    try {
      if (refreshToken) await authApi.logout(refreshToken);
    } catch {
      // Session is dropped locally even if the server call fails.
    }
    clearTokens();
    dispatch(clearCredentials());
    navigate("/auth/login", { replace: true });
  };
}
