import { z } from "zod";
import { isValidPhoneNumber } from "libphonenumber-js";

const timeRegex = /^([01]\d|2[0-3]):[0-5]\d$/;

const required = (label: string, max = 100) =>
  z
    .string()
    .trim()
    .min(1, `${label} is required`)
    .max(max, "Keep it under " + max + " characters");

export const organizationSchema = z
  .object({
    name: required("Clinic name"),
    addressLine1: required("Address line 1", 200),
    addressLine2: z.string().trim().max(200, "Keep it under 200 characters"),
    city: required("City"),
    state: required("State"),
    postalCode: required("Postal code", 20),
    contactNumbers: z
      .array(
        z.object({
          value: z
            .string()
            .min(1, "Enter a contact number")
            .refine((v) => isValidPhoneNumber(v), "Enter a valid phone number"),
        }),
      )
      .min(1, "Add at least one contact number"),
    openingTime: z.string().regex(timeRegex, "Enter a time"),
    closingTime: z.string().regex(timeRegex, "Enter a time"),
    timezone: z.string().min(1, "Choose a timezone"),
  })
  .refine((v) => !timeRegex.test(v.openingTime) || !timeRegex.test(v.closingTime) || v.openingTime < v.closingTime, {
    path: ["closingTime"],
    message: "Closing time must be after opening time",
  });

export type OrganizationFormValues = z.infer<typeof organizationSchema>;
