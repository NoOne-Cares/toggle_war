import { isAxiosError, type AxiosResponse } from "axios";
import { toast } from "sonner";

import { api } from "@/lib/axios";
import { queryClient } from "@/lib/queryClient";
import { store } from "@/store";
import { isOrgAdmin } from "@/features/auth/lib/session";
import type { AccessState, Entitlements } from "@/features/subscription/api/subscription-api";
import { ENTITLEMENTS_KEY } from "@/features/subscription/hooks/use-subscription";
import { ACCESS_COPY, BILLING_PATH } from "@/features/subscription/lib/plans";

/** Error codes the API puts in `details.code` (backend: SUBSCRIPTION_ERRORS). */
const CODES = {
  locked: "SUBSCRIPTION_LOCKED",
  readOnly: "SUBSCRIPTION_READ_ONLY",
  suspended: "ORGANIZATION_SUSPENDED",
  featureNotInPlan: "FEATURE_NOT_IN_PLAN",
  storageExceeded: "STORAGE_LIMIT_EXCEEDED",
  messageQuotaExceeded: "MESSAGE_QUOTA_EXCEEDED",
} as const;

type BlockCode = (typeof CODES)[keyof typeof CODES];

const STATE_BY_CODE: Partial<Record<BlockCode, Exclude<AccessState, "full">>> = {
  [CODES.locked]: "locked",
  [CODES.readOnly]: "read_only",
  [CODES.suspended]: "suspended",
};

function goToBilling() {
  // Imported lazily: the router imports every page, and pages import this module.
  void import("@/routes").then(({ router }) => router.navigate(BILLING_PATH));
}

function toastFor(code: BlockCode, serverMessage: string | undefined) {
  const admin = isOrgAdmin(store.getState().auth.user);
  const action = admin ? { label: "View plans", onClick: goToBilling } : undefined;
  // One toast per reason: a page firing five blocked requests shows it once.
  const options = { id: code, action, duration: 8000 };

  const state = STATE_BY_CODE[code];
  if (state) {
    const copy = ACCESS_COPY[state];
    toast.warning(copy.title, { ...options, description: admin ? copy.admin : copy.staff });
    return;
  }

  switch (code) {
    case CODES.featureNotInPlan:
      toast.info("Available on Pro+", {
        ...options,
        description: admin
          ? "Upgrade to Pro+ to use this feature."
          : "Ask your clinic owner to upgrade to Pro+ to use this feature.",
      });
      return;
    case CODES.storageExceeded:
      toast.warning("Storage is full", {
        ...options,
        description: serverMessage ?? "Upgrade your plan or add storage to upload more files.",
      });
      return;
    case CODES.messageQuotaExceeded:
      toast.warning("Message allowance used up", {
        ...options,
        description: serverMessage ?? "Add a message pack or upgrade to send more this month.",
      });
  }
}

// Components already toast their own request errors (25 call sites). For a
// subscription block, the toast above (with its "View plans" action) is the
// one to keep: for a moment after it, an error toast carrying the same server
// message is dropped instead of stacking a second copy.
const recentlyHandled = new Map<string, number>();
const SUPPRESS_MS = 1500;

function patchErrorToast() {
  const original = toast.error;
  toast.error = ((message, data) => {
    const text = typeof message === "string" ? message : undefined;
    const at = text ? recentlyHandled.get(text) : undefined;
    if (at !== undefined && Date.now() - at < SUPPRESS_MS) return "";
    return original(message, data);
  }) as typeof toast.error;
}

// The server sends X-Subscription-State on every authenticated response. When
// it disagrees with what the app shell shows (a payment just landed, a
// deadline just passed), refresh the entitlements so banners and gates follow.
function syncState(response: AxiosResponse) {
  const state = response.headers?.["x-subscription-state"] as AccessState | undefined;
  if (!state) return;
  const cached = queryClient.getQueryData<Entitlements>(ENTITLEMENTS_KEY);
  if (cached && cached.accessState !== state) {
    void queryClient.invalidateQueries({ queryKey: ENTITLEMENTS_KEY });
  }
}

let installed = false;

/** Turns the API's subscription blocks into one clear toast each. Call once at startup. */
export function installSubscriptionGuard() {
  if (installed) return;
  installed = true;
  patchErrorToast();

  api.interceptors.response.use(
    (response) => {
      syncState(response);
      return response;
    },
    (error) => {
      if (isAxiosError(error) && error.response) {
        syncState(error.response);
        const data = error.response.data as { error?: string; details?: { code?: string } } | undefined;
        const code = data?.details?.code as BlockCode | undefined;
        if (code && Object.values(CODES).includes(code)) {
          if (data?.error) recentlyHandled.set(data.error, Date.now());
          toastFor(code, data?.error);
          if (STATE_BY_CODE[code]) void queryClient.invalidateQueries({ queryKey: ENTITLEMENTS_KEY });
        }
      }
      return Promise.reject(error);
    },
  );
}
