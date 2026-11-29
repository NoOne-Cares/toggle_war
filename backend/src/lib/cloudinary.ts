// Active object-storage backend. Exports the exact same function
// names/signatures as src/lib/r2.ts (which is built and ready, just not
// wired in) so migrating later is a one-line import swap in each call site
// — see that file's header comment.

import { v2 as cloudinary } from "cloudinary";
import { env } from "@/config/env";
import { AppError } from "@/middlewares/error-handler";

const isConfigured = Boolean(env.cloudinary.cloudName && env.cloudinary.apiKey && env.cloudinary.apiSecret);

if (isConfigured) {
  cloudinary.config({
    cloud_name: env.cloudinary.cloudName,
    api_key: env.cloudinary.apiKey,
    api_secret: env.cloudinary.apiSecret,
  });
}

function requireConfigured(): void {
  if (!isConfigured) {
    throw new AppError("Object storage is not configured on this server", 503);
  }
}

// `key` doubles as the Cloudinary public_id (folder-like paths work the
// same way, e.g. "organizations/<id>/user-photos/<uuid>"). Format is
// always forced to jpg — both here and in the compress worker's re-upload
// — so the delivered URL's extension never changes between the raw upload
// and the compressed overwrite, matching R2's "same key, same URL" model.
export async function uploadBuffer(key: string, buffer: Buffer, _contentType: string): Promise<string> {
  requireConfigured();

  await new Promise<void>((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(
      { public_id: key, resource_type: "image", format: "jpg", overwrite: true, invalidate: true },
      (error) => {
        if (error) {
          reject(error);
          return;
        }
        resolve();
      },
    );
    stream.end(buffer);
  });

  // Deliberately NOT `result.secure_url` from the upload response — that
  // bakes in a version number, which Cloudinary can bump on the next
  // overwrite (the compress worker re-uploading this same key), making a
  // stored versioned URL go stale. This version-less URL + `invalidate:
  // true` above is Cloudinary's documented pattern for a link that stays
  // stable and always serves the current content across overwrites.
  return publicUrlFor(key);
}

function publicUrlFor(key: string): string {
  return cloudinary.url(key, { secure: true, resource_type: "image", format: "jpg" });
}

export async function getObjectBuffer(key: string): Promise<Buffer> {
  requireConfigured();

  const response = await fetch(publicUrlFor(key));
  if (!response.ok) {
    throw new Error(`Failed to fetch ${key} from Cloudinary: ${response.status} ${response.statusText}`);
  }
  return Buffer.from(await response.arrayBuffer());
}

export async function deleteObject(key: string): Promise<void> {
  requireConfigured();
  // `invalidate: true` purges the CDN edge cache immediately — without it
  // the asset is gone from storage right away but a stale cached copy can
  // keep serving 200s at the old URL until its TTL expires.
  await cloudinary.uploader.destroy(key, { resource_type: "image", invalidate: true });
}

// For a manual org wipe (alongside purgeTenantData in tenant-purge.ts):
// clears everything under an organization's prefix in one go. `invalidate`
// matters even more here than in deleteObject — this is what actually
// makes "wiped" mean wiped for photos that may include patient PII.
export async function deleteObjectsByPrefix(prefix: string): Promise<number> {
  requireConfigured();
  const result = await cloudinary.api.delete_resources_by_prefix(prefix, {
    resource_type: "image",
    invalidate: true,
  });
  return Object.keys(result.deleted ?? {}).length;
}
