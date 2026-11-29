import { z } from "zod";
import { isValidPhoneNumber } from "libphonenumber-js";

const optionalPhone = z
  .string()
  .optional()
  .refine((v) => !v || isValidPhoneNumber(v), "Enter a valid phone number");

// Extra details for a clinic owner who is also a dentist. Present only when they
// answer "Are you a dentist?" with yes.
export const dentistDetailsSchema = z.object({
  department: z.string().min(1, "Select a department"),
  registrationNumber: z
    .string()
    .trim()
    .min(1, "Registration number is required")
    .max(50, "Keep it under 50 characters"),
  colorCode: z.string().regex(/^#[0-9A-Fa-f]{6}$/, "Choose a calendar colour"),
});
export type DentistDetails = z.infer<typeof dentistDetailsSchema>;

// A single trailing hyphen is allowed while typing ("suman-"); it is trimmed on submit.
const slugRegex = /^[a-z0-9]+(-[a-z0-9]+)*-?$/;
const orgSlug = z
  .string()
  .min(1, "Clinic ID is required")
  .min(2, "Use at least 2 characters")
  .max(63, "Keep it under 64 characters")
  .regex(slugRegex, "Use lowercase letters, numbers and hyphens only");

export const loginSchema = z.object({
  organizationSlug: orgSlug,
  email: z.string().min(1, "Email is required").email("Enter a valid email"),
  password: z.string().min(1, "Password is required"),
  rememberMe: z.boolean().optional(),
});
export type LoginValues = z.infer<typeof loginSchema>;

export const registerSchema = z.object({
  organizationName: z
    .string()
    .min(1, "Clinic name is required")
    .min(2, "Use at least 2 characters"),
  organizationSlug: orgSlug,
  clinicRegistrationNumber: z
    .string()
    .min(1, "Clinic registration number is required"),
  contactNumber: z
    .string()
    .min(1, "Contact number is required")
    .refine((v) => isValidPhoneNumber(v), "Enter a valid phone number"),
  addressLine1: z
    .string()
    .min(1, "Address is required")
    .min(2, "Use at least 2 characters"),
  addressLine2: z.string().optional(),
  city: z.string().min(1, "City is required"),
  state: z.string().min(1, "State is required"),
  postalCode: z.string().min(1, "Postal code is required"),
  countryCode: z.string().length(2, "Use a 2-letter country code"),
  firstName: z.string().min(1, "First name is required"),
  lastName: z.string().min(1, "Last name is required"),
  phone: optionalPhone,
  email: z.string().min(1, "Email is required").email("Enter a valid email"),
  password: z.string().min(8, "Password must be at least 8 characters"),
  dentist: dentistDetailsSchema.optional(),
});
export type RegisterValues = z.infer<typeof registerSchema>;

export type RegisterPayload = Omit<
  RegisterValues,
  "contactNumber" | "dentist"
> & {
  contactNumbers: string[];
  /** True when the owner is also a dentist; then department, registrationNumber and colorCode are sent. */
  isDoctor: boolean;
} & Partial<DentistDetails>;

export const acceptInviteSchema = z.object({
  firstName: z.string().min(1, "First name is required"),
  lastName: z.string().min(1, "Last name is required"),
  phone: optionalPhone,
  password: z.string().min(8, "Password must be at least 8 characters"),
});
export type AcceptInviteValues = z.infer<typeof acceptInviteSchema>;

export const verifyEmailSchema = z.object({
  otp: z.string().length(6, "Enter the 6-digit code"),
});
export type VerifyEmailValues = z.infer<typeof verifyEmailSchema>;

export const forgotPasswordSchema = z.object({
  organizationSlug: orgSlug,
  email: z.string().min(1, "Email is required").email("Enter a valid email"),
});
export type ForgotPasswordValues = z.infer<typeof forgotPasswordSchema>;

export const resetPasswordSchema = z
  .object({
    otp: z.string().length(6, "Enter the 6-digit code"),
    newPassword: z
      .string()
      .min(8, "Password must be at least 8 characters")
      .max(200, "Keep it under 200 characters"),
    confirmPassword: z.string().min(1, "Confirm your new password"),
  })
  .refine((v) => v.newPassword === v.confirmPassword, {
    path: ["confirmPassword"],
    message: "Passwords don't match",
  });
export type ResetPasswordValues = z.infer<typeof resetPasswordSchema>;
