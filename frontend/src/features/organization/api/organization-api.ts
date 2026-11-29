import { api } from "@/lib/axios";

/** GET /organization */
export type OrganizationDetails = {
  id: string;
  name: string;
  slug: string;
  status: "trial" | "active" | "suspended" | "cancelled";
  countryCode: string;
  addressLine1: string;
  addressLine2: string | null;
  city: string;
  state: string;
  postalCode: string;
  clinicRegistrationNumber: string;
  contactNumbers: string[];
  /** 24h "HH:MM" */
  openingTime: string;
  closingTime: string;
  /** IANA zone, e.g. "Asia/Kolkata". Decides what "today" and every calendar window mean. */
  timezone?: string;
};

/** PATCH /organization accepts any subset; at least one field is required. */
export type OrganizationUpdate = Partial<
  Pick<
    OrganizationDetails,
    | "name"
    | "addressLine1"
    | "addressLine2"
    | "city"
    | "state"
    | "postalCode"
    | "contactNumbers"
    | "openingTime"
    | "closingTime"
    | "timezone"
  >
>;

export const organizationApi = {
  get: () =>
    api
      .get<{ data: OrganizationDetails }>("/organization")
      .then((res) => res.data.data),

  /** Org Admin only. Slug and clinic registration number are fixed at registration. */
  update: (values: OrganizationUpdate) =>
    api
      .patch<{ data: OrganizationDetails }>("/organization", values)
      .then((res) => res.data.data),
};
