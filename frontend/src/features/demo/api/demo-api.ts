import { api } from "@/lib/axios";
import type { AuthResult } from "@/features/auth/api/auth-api";

export const demoApi = {
  /** POST /demo/start: a temporary clinic and a session for it. */
  start: () => api.post<{ data: AuthResult }>("/demo/start").then((res) => res.data.data),
};
