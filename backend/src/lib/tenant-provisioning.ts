import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { Client as PgClient } from "pg";
import { env } from "@/config/env";
import { logger } from "@/lib/logger";

const TENANT_MIGRATIONS_DIR = path.join(process.cwd(), "prisma", "tenant", "migrations");

export function generateTenantDatabaseName(): string {
  // Never derived from user input (org name/slug) — this becomes a raw SQL
  // identifier, so it must be something we fully control.
  return `tenant_${crypto.randomBytes(8).toString("hex")}`;
}

export function buildTenantDatabaseUrl(databaseName: string): string {
  const url = new URL(env.tenantDbAdminUrl);
  url.pathname = `/${databaseName}`;
  return url.toString();
}

async function withAdminConnection<T>(fn: (client: PgClient) => Promise<T>): Promise<T> {
  const client = new PgClient({ connectionString: env.tenantDbAdminUrl });
  await client.connect();
  try {
    return await fn(client);
  } finally {
    await client.end();
  }
}

export async function createTenantDatabase(databaseName: string): Promise<void> {
  await withAdminConnection(async (admin) => {
    await admin.query(`CREATE DATABASE "${databaseName}"`);
  });
  logger.info(`Provisioned tenant database ${databaseName}`);
}

export async function dropTenantDatabase(databaseName: string): Promise<void> {
  await withAdminConnection(async (admin) => {
    await admin.query(
      `SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()`,
      [databaseName],
    );
    await admin.query(`DROP DATABASE IF EXISTS "${databaseName}"`);
  });
  logger.info(`Dropped tenant database ${databaseName}`);
}

export async function applyTenantMigrations(databaseUrl: string): Promise<void> {
  const folders = fs
    .readdirSync(TENANT_MIGRATIONS_DIR)
    .filter((name) => fs.statSync(path.join(TENANT_MIGRATIONS_DIR, name)).isDirectory())
    .sort();

  const client = new PgClient({ connectionString: databaseUrl });
  await client.connect();
  try {
    for (const folder of folders) {
      const sqlPath = path.join(TENANT_MIGRATIONS_DIR, folder, "migration.sql");
      if (!fs.existsSync(sqlPath)) continue;
      const sql = fs.readFileSync(sqlPath, "utf8");
      await client.query(sql);
    }
  } finally {
    await client.end();
  }
}
