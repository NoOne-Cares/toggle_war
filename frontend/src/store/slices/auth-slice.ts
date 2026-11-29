import { createSlice, type PayloadAction } from "@reduxjs/toolkit";
import type { AuthUser } from "@/features/auth/api/auth-api";

type AuthState = {
  user: AuthUser | null;
  /**
   * "unreachable": a session exists but GET /auth/me couldn't be answered
   * (offline, server error). The session is kept so a retry can restore it.
   */
  status: "idle" | "authenticated" | "unauthenticated" | "unreachable";
};

const initialState: AuthState = {
  user: null,
  status: "idle",
};

// The clinic's own details (name, hours, timezone) come from GET /organization
// through React Query, not from here: no auth response carries them.
const authSlice = createSlice({
  name: "auth",
  initialState,
  reducers: {
    setCredentials: (state, action: PayloadAction<{ user: AuthUser }>) => {
      state.user = action.payload.user;
      state.status = "authenticated";
    },
    clearCredentials: (state) => {
      state.user = null;
      state.status = "unauthenticated";
    },
    sessionUnreachable: (state) => {
      state.status = "unreachable";
    },
    /** Starts the session check again. */
    retrySession: (state) => {
      state.status = "idle";
    },
  },
});

export const {
  setCredentials,
  clearCredentials,
  sessionUnreachable,
  retrySession,
} = authSlice.actions;
export default authSlice.reducer;
