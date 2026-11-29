import { api } from "@/lib/axios";
import type {
  AcceptInviteValues,
  LoginValues,
  RegisterPayload,
} from "@/features/auth/schemas";

export type AuthUser = {
  id: string;
  /** Present on the login/verify/invite responses; GET /auth/me sends organizationName instead. */
  organizationId?: string;
  /** Only on GET /auth/me. */
  organizationName?: string | null;
  firstName: string;
  lastName: string;
  displayName: string;
  roles: string[];
  email: string | null;
  phone: string | null;
  status: "active" | "invited" | "disabled";
  /** Profile photo URL, when the user has set one. */
  photoUrl?: string | null;
};

export type TokenPair = {
  accessToken: string;
  refreshToken: string;
  expiresAt: string;
};

/** Login, OTP verification and invite acceptance all answer with the user and a token pair. */
export type AuthResult = TokenPair & { user: AuthUser };

export type RegisterResult = {
  organization: { id: string; name: string; slug: string };
  user: AuthUser;
  message?: string;
};

export const authApi = {
  login: ({ email, password, organizationSlug }: LoginValues) =>
    api
      .post<{ data: AuthResult }>("/auth/login", {
        email,
        password,
        organizationSlug: organizationSlug.replace(/-+$/, ""),
      })
      .then((res) => res.data.data),

  register: (payload: RegisterPayload) =>
    api
      .post<{ data: RegisterResult }>("/auth/register", payload)
      .then((res) => res.data.data),

  verifyOtp: (values: {
    organizationSlug: string;
    email: string;
    otp: string;
  }) =>
    api
      .post<{ data: AuthResult }>("/auth/verify-otp", values)
      .then((res) => res.data.data),

  resendOtp: (values: { organizationSlug: string; email: string }) =>
    api
      .post<{ data: { message: string } }>("/auth/resend-otp", values)
      .then((res) => res.data.data),

  forgotPassword: ({
    organizationSlug,
    email,
  }: {
    organizationSlug: string;
    email: string;
  }) =>
    api
      .post<{ data: { message: string } }>("/auth/forgot-password", {
        organizationSlug: organizationSlug.replace(/-+$/, ""),
        email,
      })
      .then((res) => res.data.data),

  resetPassword: ({
    organizationSlug,
    ...values
  }: {
    organizationSlug: string;
    email: string;
    otp: string;
    newPassword: string;
  }) =>
    api
      .post<{ data: { message: string } }>("/auth/reset-password", {
        organizationSlug: organizationSlug.replace(/-+$/, ""),
        ...values,
      })
      .then((res) => res.data.data),

  me: () =>
    api.get<{ data: AuthUser }>("/auth/me").then((res) => res.data.data),

  logout: (refreshToken: string) =>
    api.post("/auth/logout", { refreshToken }).then(() => undefined),

  acceptInvite: ({
    token,
    ...values
  }: AcceptInviteValues & { token: string }) =>
    api
      .post<{ data: AuthResult }>("/invites/accept", { token, ...values })
      .then((res) => res.data.data),
};
