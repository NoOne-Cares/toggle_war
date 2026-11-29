import { z } from "zod";

const HH_MM_REGEX = /^([01]\d|2[0-3]):([0-5]\d)$/;
const hhmm = z.string().regex(HH_MM_REGEX, "Must be in HH:MM 24h format");

// Slug, clinicRegistrationNumber, status, and databaseUrl are deliberately
// excluded — slug/registration number are identity fields set at
// registration, and status/databaseUrl are platform-admin-only (see
// /admin/organizations, super-admin auth).
//
// openingTime/closingTime live here too (no separate /organization/hours
// route) — the service layer cross-validates ordering against whichever of
// the two wasn't provided in this request (see updateDetails()).
export const updateOrganizationSchema = z
  .object({
    name: z.string().min(1).optional(),
    addressLine1: z.string().min(1).optional(),
    addressLine2: z.string().optional(),
    city: z.string().min(1).optional(),
    state: z.string().min(1).optional(),
    postalCode: z.string().min(1).optional(),
    contactNumbers: z.array(z.string()).min(1).optional(),
    openingTime: hhmm.optional(),
    closingTime: hhmm.optional(),
    // IANA name (e.g. "Asia/Kolkata") — validated by attempting to actually
    // use it, since there's no built-in "is this a valid IANA zone" check.
    timezone: z
      .string()
      .min(1)
      .refine((tz) => {
        try {
          Intl.DateTimeFormat(undefined, { timeZone: tz });
          return true;
        } catch {
          return false;
        }
      }, "Must be a valid IANA timezone name, e.g. \"Asia/Kolkata\"")
      .optional(),
  })
  .refine((data) => Object.values(data).some((v) => v !== undefined), {
    message: "At least one field must be provided",
  })
  .refine((data) => !data.openingTime || !data.closingTime || data.openingTime < data.closingTime, {
    message: "openingTime must be before closingTime",
    path: ["closingTime"],
  });
