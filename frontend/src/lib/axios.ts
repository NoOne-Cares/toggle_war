import axios, { isAxiosError, type InternalAxiosRequestConfig } from "axios";
import Cookies from "js-cookie";

export const AUTH_TOKEN_COOKIE = "predent_auth_token";
export const REFRESH_TOKEN_COOKIE = "predent_refresh_token";
export const REMEMBER_COOKIE = "predent_remember";
export const REMEMBER_DAYS = 30;

const baseURL = import.meta.env.VITE_API_BASE_URL ?? "/api/v1";

export const api = axios.create({
  baseURL,
  headers: {
    "Content-Type": "application/json",
  },
});

type RetryableConfig = InternalAxiosRequestConfig & { _retry?: boolean };

let refreshPromise: Promise<string> | null = null;

function clearSessionAndRedirect() {
  Cookies.remove(AUTH_TOKEN_COOKIE);
  Cookies.remove(REFRESH_TOKEN_COOKIE);
  Cookies.remove(REMEMBER_COOKIE);
  if (!window.location.pathname.startsWith("/auth")) {
    window.location.assign("/auth/login");
  }
}

// Endpoints that must never trigger a refresh (/auth/me and others should).
const NO_REFRESH_URLS = [
  "/auth/login",
  "/auth/register",
  "/auth/verify-otp",
  "/auth/refresh",
  "/auth/logout",
  "/invites/accept",
];

function refreshAccessToken(): Promise<string> {
  const refreshToken = Cookies.get(REFRESH_TOKEN_COOKIE);
  if (!refreshToken) return Promise.reject(new Error("No refresh token"));

  refreshPromise ??= axios
    .post(`${baseURL}/auth/refresh`, { refreshToken })
    .then((res) => {
      const { accessToken, refreshToken: nextRefresh } = res.data.data;
      // Keep the original lifetime: "remember me" sessions stay persistent.
      const expires = Cookies.get(REMEMBER_COOKIE) ? REMEMBER_DAYS : undefined;
      Cookies.set(AUTH_TOKEN_COOKIE, accessToken, { expires });
      Cookies.set(REFRESH_TOKEN_COOKIE, nextRefresh, { expires });
      return accessToken as string;
    })
    .finally(() => {
      refreshPromise = null;
    });

  return refreshPromise;
}

api.interceptors.request.use((config) => {
  const token = Cookies.get(AUTH_TOKEN_COOKIE);
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

api.interceptors.response.use(
  (res) => res,
  async (error) => {
    const config = isAxiosError(error)
      ? (error.config as RetryableConfig | undefined)
      : undefined;
    const isAuthCall = NO_REFRESH_URLS.some((u) => config?.url?.startsWith(u));
    if (
      isAxiosError(error) &&
      error.response?.status === 401 &&
      config &&
      !config._retry &&
      !isAuthCall
    ) {
      config._retry = true;
      try {
        const token = await refreshAccessToken();
        config.headers.Authorization = `Bearer ${token}`;
        return api(config);
      } catch (refreshError) {
        // Only drop the session when the server rejected the refresh token,
        // not on transient network failures.
        const status = isAxiosError(refreshError)
          ? refreshError.response?.status
          : undefined;
        if (!isAxiosError(refreshError) || (status && status < 500)) {
          clearSessionAndRedirect();
        } else {
          // Report the outage, not the stale 401, so callers keep the session.
          return Promise.reject(refreshError);
        }
      }
    }
    return Promise.reject(error);
  },
);
