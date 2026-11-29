import { NextFunction, Request, Response } from "express";
import multer from "multer";
import { AppError } from "@/middlewares/error-handler";

const MAX_PHOTO_BYTES = 5 * 1024 * 1024; // 5MB

const imagesOnly: multer.Options["fileFilter"] = (_req, file, cb) => {
  if (!file.mimetype.startsWith("image/")) {
    cb(new Error("Only image uploads are allowed"));
    return;
  }
  cb(null, true);
};

// Memory storage only — files are streamed straight to object storage
// (see src/lib/cloudinary.ts) and never touch local disk.
const uploadPhoto = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_PHOTO_BYTES },
  fileFilter: imagesOnly,
});

const MAX_CLINICAL_IMAGE_BYTES = 15 * 1024 * 1024; // X-rays run larger than profile photos
const MAX_CLINICAL_IMAGES_PER_REQUEST = 10;

const uploadClinicalImage = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_CLINICAL_IMAGE_BYTES, files: MAX_CLINICAL_IMAGES_PER_REQUEST },
  fileFilter: imagesOnly,
});

// multer surfaces file-size/type-filter failures as a plain Error passed to
// its own callback, which bypasses our AppError-aware error handler unless
// we translate it here.
function withAppErrors(middleware: (req: Request, res: Response, cb: (err: unknown) => void) => void) {
  return (req: Request, res: Response, next: NextFunction) => {
    middleware(req, res, (err: unknown) => {
      if (err instanceof Error) {
        next(new AppError(err.message, 400));
        return;
      }
      next();
    });
  };
}

export function uploadSinglePhoto(fieldName: string) {
  return withAppErrors(uploadPhoto.single(fieldName));
}

export function uploadClinicalImages(fieldName: string) {
  return withAppErrors(uploadClinicalImage.array(fieldName, MAX_CLINICAL_IMAGES_PER_REQUEST));
}
