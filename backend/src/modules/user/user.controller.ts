import { randomUUID } from "node:crypto";
import { NextFunction, Request, Response } from "express";
import { userService } from "@/modules/user/user.service";
import { AppError } from "@/middlewares/error-handler";
import { logger } from "@/lib/logger";
import { DEFAULT_ADMIN_ROLE } from "@/modules/auth/roles.constants";
import { uploadBuffer, deleteObject } from "@/lib/cloudinary";
import { checkStorageQuota, adjustStorageUsage } from "@/lib/storage-quota";
import { imageCompressQueue } from "@/queues/jobs/image-compress.job";

function pickDoctorFields(body: Record<string, unknown>) {
  const { department, registrationNumber, colorCode } = body;
  return {
    ...(department !== undefined && { department: department as string }),
    ...(registrationNumber !== undefined && { registrationNumber: registrationNumber as string }),
    ...(colorCode !== undefined && { colorCode: colorCode as string }),
  };
}

export const userController = {
  async list(req: Request, res: Response, next: NextFunction) {
    try {
      const users = await userService.findAllInOrg(req.auth!.organizationId);
      res.json({ data: users });
    } catch (err) {
      next(err);
    }
  },

  async listDoctors(req: Request, res: Response, next: NextFunction) {
    try {
      const doctors = await userService.findDoctorsInOrg(req.auth!.organizationId);
      res.json({ data: doctors });
    } catch (err) {
      next(err);
    }
  },

  async getById(req: Request, res: Response, next: NextFunction) {
    try {
      const user = await userService.findById(req.params.id, req.auth!.organizationId);
      if (!user) {
        throw new AppError("User not found", 404);
      }
      res.json({ data: user });
    } catch (err) {
      next(err);
    }
  },

  async addRole(req: Request, res: Response, next: NextFunction) {
    try {
      const user = await userService.addRole(
        req.params.id,
        req.auth!.organizationId,
        req.body.role,
        pickDoctorFields(req.body),
      );
      res.json({ data: user });
    } catch (err) {
      next(err);
    }
  },

  async changeRole(req: Request, res: Response, next: NextFunction) {
    try {
      const user = await userService.changeRole(
        req.params.id,
        req.auth!.organizationId,
        req.body.role,
        pickDoctorFields(req.body),
        req.auth!.userId,
      );
      res.json({ data: user });
    } catch (err) {
      next(err);
    }
  },

  async deleteUser(req: Request, res: Response, next: NextFunction) {
    try {
      await userService.deleteUser(req.params.id, req.auth!.organizationId, req.auth!.userId);
      res.status(204).send();
    } catch (err) {
      next(err);
    }
  },

  async updateDoctorProfile(req: Request, res: Response, next: NextFunction) {
    try {
      const isSelf = req.params.id === req.auth!.userId;
      const isOrgAdmin = req.auth!.roles.includes(DEFAULT_ADMIN_ROLE);
      if (!isSelf && !isOrgAdmin) {
        throw new AppError("You can only update your own doctor profile", 403);
      }

      const user = await userService.updateDoctorProfile(
        req.params.id,
        req.auth!.organizationId,
        pickDoctorFields(req.body),
      );
      res.json({ data: user });
    } catch (err) {
      next(err);
    }
  },

  // Accepts either application/json (text fields only) or multipart/form-data
  // (text fields plus an optional `photo` file) — one request updates
  // whatever combination of profile fields and/or photo was sent.
  //
  // The photo is uploaded to R2 as-is first so the response doesn't wait on
  // image processing, then a background job compresses it in place (see
  // image-compress.worker.ts) — the URL/key never change, only the bytes
  // behind them, a few seconds later.
  async updateMyProfile(req: Request, res: Response, next: NextFunction) {
    try {
      const { firstName, lastName, phone } = req.body;
      const { organizationId, userId } = req.auth!;

      let photoUpdate: { photoUrl: string; photoKey: string; photoSizeBytes: number } | undefined;

      if (req.file) {
        await checkStorageQuota(organizationId, req.file.size);

        // No extension in the key itself — Cloudinary appends its own
        // format extension to public_id automatically (a key ending in
        // ".jpg" would double up as "....jpg.jpg"); S3/R2 doesn't care
        // either way since Content-Type, not the key, is what governs
        // rendering.
        const key = `organizations/${organizationId}/user-photos/${userId}/${randomUUID()}`;
        const photoUrl = await uploadBuffer(key, req.file.buffer, req.file.mimetype);

        // Clean up the previous photo (best-effort) so replacing it
        // doesn't silently leak storage quota.
        const previous = await userService.getPhotoMeta(userId, organizationId);
        if (previous?.photoKey) {
          await deleteObject(previous.photoKey).catch((err) =>
            logger.warn(`Failed to delete old photo ${previous.photoKey}: ${err.message}`),
          );
          await adjustStorageUsage(organizationId, -(previous.photoSizeBytes ?? 0));
        }

        await adjustStorageUsage(organizationId, req.file.size);
        await imageCompressQueue.add("compress", { key });

        photoUpdate = { photoUrl, photoKey: key, photoSizeBytes: req.file.size };
      }

      if (firstName === undefined && lastName === undefined && phone === undefined && !photoUpdate) {
        throw new AppError("At least one field or a photo must be provided", 400);
      }

      const user = await userService.updateProfile(userId, organizationId, {
        ...(firstName !== undefined && { firstName }),
        ...(lastName !== undefined && { lastName }),
        ...(phone !== undefined && { phone }),
        ...(photoUpdate && photoUpdate),
      });
      res.json({ data: user });
    } catch (err) {
      next(err);
    }
  },
};
