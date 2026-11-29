import { Router } from "express";
import { appointmentController } from "@/modules/appointments/appointment.controller";
import { authenticate } from "@/middlewares/authenticate";
import { validate } from "@/middlewares/validate";
import {
  bookAppointmentSchema,
  rescheduleAppointmentSchema,
  updateAppointmentStatusSchema,
} from "@/modules/appointments/appointment.validation";

export const appointmentRouter = Router();

appointmentRouter.use(authenticate);

// Any authenticated tenant member can book — AppointmentService.book()
// derives the `source`/`bookedById` attribution from req.auth itself, so
// there's nothing role-gated about who is allowed to book here.
appointmentRouter.post("/", validate(bookAppointmentSchema), appointmentController.book);
appointmentRouter.get("/", appointmentController.list);
// Must come before /:id or "today" would be parsed as an appointment id.
appointmentRouter.get("/today", appointmentController.today);
appointmentRouter.get("/:id", appointmentController.getById);
appointmentRouter.patch(
  "/:id/status",
  validate(updateAppointmentStatusSchema),
  appointmentController.updateStatus,
);
// Reschedule: change the doctor and/or the appointment time.
appointmentRouter.patch("/:id", validate(rescheduleAppointmentSchema), appointmentController.reschedule);
// Soft delete — cancels the appointment (status history is append-only, the
// row is never actually removed) and reflows the rest of that doctor's day
// forward to close the gap. See appointmentService.updateStatus.
appointmentRouter.delete("/:id", appointmentController.cancel);
