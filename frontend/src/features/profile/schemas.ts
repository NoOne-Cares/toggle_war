import { z } from "zod";
import { isValidPhoneNumber } from "libphonenumber-js";

const baseProfileSchema = z.object({
  firstName: z
    .string()
    .trim()
    .min(1, "First name is required")
    .max(50, "Keep it under 50 characters"),
  lastName: z
    .string()
    .trim()
    .min(1, "Last name is required")
    .max(50, "Keep it under 50 characters"),
  phone: z
    .string()
    .optional()
    .refine((v) => !v || isValidPhoneNumber(v), "Enter a valid phone number"),
  department: z.string().optional(),
  registrationNumber: z
    .string()
    .trim()
    .max(50, "Keep it under 50 characters")
    .optional(),
  colorCode: z.string().optional(),
});

/** Doctors must also have a department and registration number. */
export const makeProfileSchema = (isDoctor: boolean) =>
  baseProfileSchema.superRefine((values, ctx) => {
    if (!isDoctor) return;
    if (!values.department) {
      ctx.addIssue({
        code: "custom",
        path: ["department"],
        message: "Select a department",
      });
    }
    if (!values.registrationNumber?.trim()) {
      ctx.addIssue({
        code: "custom",
        path: ["registrationNumber"],
        message: "Registration number is required",
      });
    }
  });

export type ProfileFormValues = z.infer<typeof baseProfileSchema>;
