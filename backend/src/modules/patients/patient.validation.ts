import { z } from "zod";

const jsonValue = z.record(z.unknown());

// organizationId and registeredById are never accepted here — the service
// layer auto-fills both from the authenticated caller (req.auth), never
// from the request body.
export const createPatientSchema = z.object({
  firstName: z.string().min(1),
  lastName: z.string().min(1),
  age: z.number().int().min(0).max(150).optional(),
  gender: z.string().optional(),
  phone: z.string().min(1),
  email: z.string().email().optional(),
  address: jsonValue.optional(),
  emergencyContact: jsonValue.optional(),
  preferredChannel: z.enum(["whatsapp", "sms", "email"]).optional(),
  allergies: z.array(z.string()).optional(),
  medications: z.array(z.string()).optional(),
  medicalHistory: jsonValue.optional(),
  insuranceInfo: jsonValue.optional(),
  tags: z.array(z.string()).optional(),
  source: z.string().optional(),
  referredByPatientId: z.string().uuid().optional(),
});

export const updatePatientSchema = createPatientSchema
  .partial()
  .refine((data) => Object.values(data).some((v) => v !== undefined), {
    message: "At least one field must be provided",
  });

export const listPatientsQuerySchema = z.object({
  q: z.string().min(1).optional(),
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
});

export const listPatientsByDoctorQuerySchema = z.object({
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
});
