import { Prisma } from "@/generated/tenant-client";
import { AppError } from "@/middlewares/error-handler";

const FIELD_LABELS: Record<string, string> = {
  registration_number: "Registration number",
  color_code: "Color code",
  email: "Email",
  phone: "Phone number",
};

export function rethrowAsAppError(err: unknown): never {
  if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
    const target = err.meta?.target;
    const fields = Array.isArray(target) ? target : String(target ?? "").split(",");
    const field = fields.map((f) => f.trim()).find((f) => f in FIELD_LABELS);
    const label = field ? FIELD_LABELS[field] : "Value";
    throw new AppError(`${label} is already in use in this organization`, 409);
  }
  // A referenced row doesn't exist — e.g. the authenticated user's id no
  // longer matches a live User row (deleted after the token was issued), or
  // a caller-supplied id was never checked before the write. Without this,
  // Postgres's raw FK violation surfaced as an uncaught 500 instead of a
  // clean 400 — found via a real "internal server error" report on
  // POST /patients/:patientId/payments (see billing.service.ts recordPayment,
  // which never validated recordedById up front).
  if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2003") {
    // meta.field_name is the constraint name (e.g. "payments_recorded_by_fkey
    // (index)") — strip the suffix Postgres/Prisma tack on so the message
    // reads as a column reference instead of raw constraint internals.
    const constraint = String(err.meta?.field_name ?? "").replace(/\s*\(index\)$/, "");
    throw new AppError(`Invalid reference: the record pointed to by "${constraint}" does not exist`, 400);
  }
  throw err;
}
