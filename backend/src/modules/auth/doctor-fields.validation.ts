import { z } from "zod";
import { DOCTOR_ROLE } from "@/modules/auth/roles.constants";

export const colorCodeSchema = z
  .string()
  .regex(/^#[0-9A-Fa-f]{6}$/, "Color code must be a hex color like #FF5733");

export const doctorFieldsShape = {
  department: z.string().min(1).max(120).optional(),
  registrationNumber: z.string().min(1).max(100).optional(),
  colorCode: colorCodeSchema.optional(),
};

interface DoctorFieldsInput {
  role: string;
  department?: string;
  registrationNumber?: string;
  colorCode?: string;
}

export function requireDoctorFields(data: DoctorFieldsInput, ctx: z.RefinementCtx) {
  if (data.role !== DOCTOR_ROLE) return;

  if (!data.department) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["department"], message: "Department is required for the Doctor role" });
  }
  if (!data.registrationNumber) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["registrationNumber"],
      message: "Registration number is required for the Doctor role",
    });
  }
  if (!data.colorCode) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["colorCode"], message: "Color code is required for the Doctor role" });
  }
}
