import { z } from "zod";
import { SYSTEM_ROLES } from "@/modules/auth/roles.constants";
import { doctorFieldsShape } from "@/modules/auth/doctor-fields.validation";
import { stripDoctorTitle } from "@/modules/user/user.util";

// Doctor fields here are optional at the schema level (unlike invites) because
// the target user may already have them set from a previous role grant —
// the service layer enforces "must be provided or already present".
export const addRoleSchema = z.object({
  role: z.enum(SYSTEM_ROLES),
  ...doctorFieldsShape,
});

export const changeRoleSchema = addRoleSchema;

export const updateDoctorProfileSchema = z
  .object(doctorFieldsShape)
  .refine((data) => Object.values(data).some((v) => v !== undefined), {
    message: "At least one field must be provided",
  });

// No "at least one field" refine here — a request with only a `photo` file
// and no text fields is valid too, and photo isn't part of this schema (it
// arrives via multer as req.file, not req.body). The controller checks that
// something — a field or a photo — was actually provided.
export const updateProfileSchema = z.object({
  // formatDisplayName() prefixes "Dr." for Doctor-role users elsewhere —
  // strip any title typed into firstName itself so it doesn't double up.
  firstName: z.string().min(1).transform(stripDoctorTitle).optional(),
  lastName: z.string().min(1).optional(),
  phone: z.string().min(1).optional(),
});
