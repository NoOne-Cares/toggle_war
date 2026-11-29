import "dotenv/config";

function required(name: string, fallback?: string): string {
  const value = process.env[name] ?? fallback;
  if (value === undefined) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

export const env = {
  nodeEnv: required("NODE_ENV", "development"),
  port: Number(required("PORT", "4000")),
  appUrl: required("APP_URL", "http://localhost:3000"),
  controlDatabaseUrl: required("CONTROL_DATABASE_URL"),
  tenantDbAdminUrl: required("TENANT_DB_ADMIN_URL"),
  defaultTenantDatabaseUrl: required("DEFAULT_TENANT_DATABASE_URL"),
  redisUrl: required("REDIS_URL", "redis://localhost:6379"),
  email: {
    resendApiKey: process.env.RESEND_API_KEY,
    fromAddress: process.env.EMAIL_FROM || "onboarding@resend.dev",
  },
  // Active object-storage backend for uploaded images. See
  // src/lib/cloudinary.ts. Left optional so the server still boots without
  // it; the upload endpoint responds 503 until these are set.
  cloudinary: {
    cloudName: process.env.CLOUDINARY_CLOUD_NAME,
    apiKey: process.env.CLOUDINARY_API_KEY,
    apiSecret: process.env.CLOUDINARY_API_SECRET,
  },
  // Cloudflare R2 (S3-compatible) — src/lib/r2.ts implements the same
  // interface as cloudinary.ts and is ready to swap in later (see that
  // file's header comment); not currently wired into any call site.
  r2: {
    accountId: process.env.R2_ACCOUNT_ID,
    accessKeyId: process.env.R2_ACCESS_KEY_ID,
    secretAccessKey: process.env.R2_SECRET_ACCESS_KEY,
    bucketName: process.env.R2_BUCKET_NAME,
    publicBaseUrl: process.env.R2_PUBLIC_BASE_URL,
  },
  // Subscription billing (src/lib/razorpay.ts). Optional so the server
  // still boots without them; checkout responds 503 until they're set.
  razorpay: {
    keyId: process.env.RAZORPAY_KEY_ID,
    keySecret: process.env.RAZORPAY_KEY_SECRET,
    webhookSecret: process.env.RAZORPAY_WEBHOOK_SECRET,
  },
  jwt: {
    accessSecret: process.env.JWT_ACCESS_SECRET || required("JWT_SECRET"),
    refreshSecret: process.env.JWT_REFRESH_SECRET || required("JWT_SECRET"),
    platformSecret: process.env.JWT_PLATFORM_SECRET || required("JWT_SECRET"),
    accessExpiresIn: required("JWT_ACCESS_EXPIRES_IN", "15m"),
    refreshExpiresInDays: Number(required("JWT_REFRESH_EXPIRES_IN_DAYS", "30")),
  },
};

export const isProduction = env.nodeEnv === "production";
