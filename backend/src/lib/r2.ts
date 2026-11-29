// NOT currently wired into any call site — object storage runs on
// Cloudinary for now (see src/lib/cloudinary.ts), which exports the exact
// same function names/signatures this file does. Migrating later is just
// swapping the import path in user.controller.ts and image-compress.worker.ts
// from "@/lib/cloudinary" to "@/lib/r2" — keep
// this file's exports in sync with cloudinary.ts's so that stays true.

import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  DeleteObjectCommand,
  DeleteObjectsCommand,
  ListObjectsV2Command,
  HeadObjectCommand,
} from "@aws-sdk/client-s3";
import { env } from "@/config/env";
import { AppError } from "@/middlewares/error-handler";

const isConfigured = Boolean(
  env.r2.accountId && env.r2.accessKeyId && env.r2.secretAccessKey && env.r2.bucketName && env.r2.publicBaseUrl,
);

// R2 speaks the S3 API — same client works against both, just pointed at
// Cloudflare's per-account endpoint instead of AWS.
const client = isConfigured
  ? new S3Client({
      region: "auto",
      endpoint: `https://${env.r2.accountId}.r2.cloudflarestorage.com`,
      credentials: {
        accessKeyId: env.r2.accessKeyId!,
        secretAccessKey: env.r2.secretAccessKey!,
      },
    })
  : null;

function requireConfigured(): S3Client {
  if (!client) {
    throw new AppError("Object storage is not configured on this server", 503);
  }
  return client;
}

export function publicUrlFor(key: string): string {
  return `${env.r2.publicBaseUrl}/${key}`;
}

// Uploads an in-memory buffer (from multer's memory storage — never written
// to local disk). Returns the object's public URL. Uploading and
// compressing are deliberately separate steps (see image-compress worker) —
// this returns fast so the API response doesn't wait on image processing.
export async function uploadBuffer(key: string, buffer: Buffer, contentType: string): Promise<string> {
  const s3 = requireConfigured();
  await s3.send(
    new PutObjectCommand({
      Bucket: env.r2.bucketName,
      Key: key,
      Body: buffer,
      ContentType: contentType,
    }),
  );
  return publicUrlFor(key);
}

export async function getObjectBuffer(key: string): Promise<Buffer> {
  const s3 = requireConfigured();
  const result = await s3.send(new GetObjectCommand({ Bucket: env.r2.bucketName, Key: key }));
  const chunks: Buffer[] = [];
  for await (const chunk of result.Body as AsyncIterable<Buffer>) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks);
}

export async function getObjectSize(key: string): Promise<number> {
  const s3 = requireConfigured();
  const result = await s3.send(new HeadObjectCommand({ Bucket: env.r2.bucketName, Key: key }));
  return result.ContentLength ?? 0;
}

export async function deleteObject(key: string): Promise<void> {
  const s3 = requireConfigured();
  await s3.send(new DeleteObjectCommand({ Bucket: env.r2.bucketName, Key: key }));
}

// For a manual org wipe (alongside purgeTenantData in tenant-purge.ts):
// clears everything under an organization's prefix in one go.
export async function deleteObjectsByPrefix(prefix: string): Promise<number> {
  const s3 = requireConfigured();
  let deleted = 0;
  let continuationToken: string | undefined;

  do {
    const listed = await s3.send(
      new ListObjectsV2Command({ Bucket: env.r2.bucketName, Prefix: prefix, ContinuationToken: continuationToken }),
    );
    const keys = (listed.Contents ?? []).map((obj) => obj.Key).filter((key): key is string => Boolean(key));
    if (keys.length > 0) {
      await s3.send(
        new DeleteObjectsCommand({
          Bucket: env.r2.bucketName,
          Delete: { Objects: keys.map((Key) => ({ Key })) },
        }),
      );
      deleted += keys.length;
    }
    continuationToken = listed.IsTruncated ? listed.NextContinuationToken : undefined;
  } while (continuationToken);

  return deleted;
}
