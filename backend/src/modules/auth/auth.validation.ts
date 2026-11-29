import { z } from "zod";
import { stripDoctorTitle } from "@/modules/user/user.util";
import { doctorFieldsShape } from "@/modules/auth/doctor-fields.validation";

export const registerSchema = z
  .object({
    organizationName: z.string().min(2).max(200),
    organizationSlug: z
      .string()
      .min(2)
      .max(63)
      .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, "Slug must be lowercase alphanumeric with hyphens"),
    countryCode: z.string().length(2).optional(),
    addressLine1: z.string().min(2).max(300),
    addressLine2: z.string().max(300).optional(),
    city: z.string().min(1).max(120),
    state: z.string().min(1).max(120),
    postalCode: z.string().min(1).max(20),
    clinicRegistrationNumber: z.string().min(1).max(100),
    contactNumbers: z.array(z.string().min(5).max(20)).min(1, "At least one clinic contact number is required"),
    // The registering admin's display name already gets "Dr." prefixed for
    // Doctor-role users elsewhere — strip any title typed into firstName
    // itself so it doesn't double up.
    firstName: z.string().min(1).max(100).transform(stripDoctorTitle),
    lastName: z.string().min(1).max(100),
    phone: z.string().min(5).max(20).optional(),
    email: z.string().email(),
    password: z.string().min(8).max(200),
    // When true, the registering owner is granted the Doctor role in
    // addition to Org Admin (see auth.service.ts register()) — the clinic's
    // owner-doctor case.
    isDoctor: z.boolean().optional().default(false),
    ...doctorFieldsShape,
  })
  .superRefine((data, ctx) => {
    if (!data.isDoctor) return;
    if (!data.department) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["department"],
        message: "Department is required when isDoctor is true",
      });
    }
    if (!data.registrationNumber) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["registrationNumber"],
        message: "Registration number is required when isDoctor is true",
      });
    }
    if (!data.colorCode) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["colorCode"],
        message: "Color code is required when isDoctor is true",
      });
    }
  });

export const loginSchema = z.object({
  organizationSlug: z.string().min(2).max(63),
  email: z.string().email(),
  password: z.string().min(1),
});

export const verifyOtpSchema = z.object({
  organizationSlug: z.string().min(2).max(63),
  email: z.string().email(),
  otp: z.string().length(6),
});

export const resendOtpSchema = z.object({
  organizationSlug: z.string().min(2).max(63),
  email: z.string().email(),
});

export const forgotPasswordSchema = z.object({
  organizationSlug: z.string().min(2).max(63),
  email: z.string().email(),
});

export const resetPasswordSchema = z.object({
  organizationSlug: z.string().min(2).max(63),
  email: z.string().email(),
  otp: z.string().length(6),
  newPassword: z.string().min(8).max(200),
});

export const refreshSchema = z.object({
  refreshToken: z.string().min(10),
});

export const logoutSchema = z.object({
  refreshToken: z.string().min(10),
});

export type RegisterInput = z.infer<typeof registerSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
export type VerifyOtpInput = z.infer<typeof verifyOtpSchema>;
export type ResendOtpInput = z.infer<typeof resendOtpSchema>;
export type ForgotPasswordInput = z.infer<typeof forgotPasswordSchema>;
export type ResetPasswordInput = z.infer<typeof resetPasswordSchema>;
