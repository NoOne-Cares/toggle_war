import { NextFunction, Request, Response } from "express";
import { AppointmentStatus } from "@/generated/tenant-client";
import { appointmentService, BookingActor } from "@/modules/appointments/appointment.service";
import { resolveRangeBounds, ScheduleRange } from "@/modules/appointments/appointment.util";
import { parsePaginationQuery } from "@/lib/pagination";
import { recordDemoAction } from "@/modules/demo/demo.tracking";

function staffActor(req: Request): BookingActor {
  return { channel: "staff", userId: req.auth!.userId, roles: req.auth!.roles };
}

function viewerOf(req: Request) {
  return { userId: req.auth!.userId, roles: req.auth!.roles };
}

const VALID_RANGES: ScheduleRange[] = ["day", "week", "month"];

export const appointmentController = {
  async book(req: Request, res: Response, next: NextFunction) {
    try {
      // Everything besides the appointment fields below is a patient detail
      // (firstName, lastName, phone, age, ...) — see bookAppointmentSchema, which merges
      // in the full patient shape alongside patientId.
      const { patientId, doctorId, appointmentType, date, startTime, durationMinutes, notes, ...patient } = req.body;
      const appointment = await appointmentService.book({
        organizationId: req.auth!.organizationId,
        patientId,
        patient,
        doctorId,
        appointmentType,
        date,
        startTime,
        durationMinutes,
        notes,
        actor: staffActor(req),
      });
      recordDemoAction(req.auth!.organizationId);
      res.status(201).json({ data: appointment });
    } catch (err) {
      next(err);
    }
  },

  async list(req: Request, res: Response, next: NextFunction) {
    try {
      const { doctorId, patientId, status, from, to, range, date } = req.query;

      // `range` (day/week/month) is a convenience for the doctor-schedule
      // view — anchored on `date` (defaults to now) — and wins over
      // explicit from/to when both are given.
      let bounds: { from?: Date; to?: Date } = {
        from: typeof from === "string" ? new Date(from) : undefined,
        to: typeof to === "string" ? new Date(to) : undefined,
      };
      if (typeof range === "string" && VALID_RANGES.includes(range as ScheduleRange)) {
        const explicitDate = typeof date === "string" ? new Date(date) : undefined;
        const { timezone, anchor } = await appointmentService.resolveScheduleContext(
          req.auth!.organizationId,
          explicitDate,
        );
        bounds = resolveRangeBounds(timezone, range as ScheduleRange, anchor);
      }

      const pagination = parsePaginationQuery(req.query);
      const { data, meta } = await appointmentService.findAllInOrgPaginated(
        req.auth!.organizationId,
        {
          doctorId: typeof doctorId === "string" ? doctorId : undefined,
          patientId: typeof patientId === "string" ? patientId : undefined,
          status: typeof status === "string" ? (status as AppointmentStatus) : undefined,
          from: bounds.from,
          to: bounds.to,
        },
        pagination,
        viewerOf(req),
      );
      res.json({ data, meta });
    } catch (err) {
      next(err);
    }
  },

  // Dedicated receptionist view: everything on today's schedule, ordered by
  // start time — what the front desk checks patients in/out against all day.
  // A Doctor only ever sees their own slice of it here too, same as
  // findAllInOrgPaginated above — see appointment.service.ts. Deliberately
  // NOT paginated — it's a single day, meant to be seen in full at once.
  async today(req: Request, res: Response, next: NextFunction) {
    try {
      const { doctorId } = req.query;
      const { timezone, anchor } = await appointmentService.resolveScheduleContext(req.auth!.organizationId);
      const { from, to } = resolveRangeBounds(timezone, "day", anchor);
      const appointments = await appointmentService.findAllInOrg(
        req.auth!.organizationId,
        {
          doctorId: typeof doctorId === "string" ? doctorId : undefined,
          from,
          to,
        },
        viewerOf(req),
      );
      res.json({ data: appointments });
    } catch (err) {
      next(err);
    }
  },

  async getById(req: Request, res: Response, next: NextFunction) {
    try {
      const appointment = await appointmentService.findById(req.params.id, req.auth!.organizationId, viewerOf(req));
      if (!appointment) {
        res.status(404).json({ error: "Appointment not found" });
        return;
      }
      res.json({ data: appointment });
    } catch (err) {
      next(err);
    }
  },

  async updateStatus(req: Request, res: Response, next: NextFunction) {
    try {
      const appointment = await appointmentService.updateStatus(
        req.params.id,
        req.auth!.organizationId,
        req.body.status,
        req.auth!.userId,
        viewerOf(req),
      );
      res.json({ data: appointment });
    } catch (err) {
      next(err);
    }
  },

  // Reschedule: move to a different doctor and/or time. Does not reflow
  // either doctor's queue (only cancelling does that) — see
  // appointmentService.reschedule().
  async reschedule(req: Request, res: Response, next: NextFunction) {
    try {
      const appointment = await appointmentService.reschedule(
        req.params.id,
        req.auth!.organizationId,
        req.body,
        viewerOf(req),
      );
      res.json({ data: appointment });
    } catch (err) {
      next(err);
    }
  },

  // Cancelling is a soft delete — the row and its status history stay (see
  // CLAUDE.md), only status flips to 'cancelled' — and reflows the rest of
  // that doctor's day forward to close the gap (appointmentService.updateStatus).
  async cancel(req: Request, res: Response, next: NextFunction) {
    try {
      await appointmentService.updateStatus(
        req.params.id,
        req.auth!.organizationId,
        "cancelled",
        req.auth!.userId,
        viewerOf(req),
      );
      res.status(204).send();
    } catch (err) {
      next(err);
    }
  },
};
