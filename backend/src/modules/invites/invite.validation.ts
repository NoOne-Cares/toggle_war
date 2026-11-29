import { z } from "zod";
import { DEFAULT_INVITE_ROLE, SYSTEM_ROLES } from "@/modules/auth/roles.constants";
import { doctorFieldsShape, requireDoctorFields } from "@/modules/auth/doctor-fields.validation";
import { stripDoctorTitle } from "@/modules/user/user.util";

export const createInviteSchema = z
  .object({
    email: z.string().email(),
    role: z.enum(SYSTEM_ROLES).default(DEFAULT_INVITE_ROLE),
    ...doctorFieldsShape,
  })
  .superRefine(requireDoctorFields);

export const acceptInviteSchema = z.object({
  token: z.string().min(10),
  // formatDisplayName() prefixes "Dr." for Doctor-role users elsewhere —
  // strip any title typed into firstName itself so it doesn't double up.
  firstName: z.string().min(1).max(100).transform(stripDoctorTitle),
  lastName: z.string().min(1).max(100),
  phone: z.string().min(5).max(20).optional(),
  password: z.string().min(8).max(200),
});

export type CreateInviteInput = z.infer<typeof createInviteSchema>;
export type AcceptInviteInput = z.infer<typeof acceptInviteSchema>;
