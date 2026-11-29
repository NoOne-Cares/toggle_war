import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import {
  BadRequest,
  isObject,
  pseudonymiseIdentifier,
  restoreIdentifier,
  sanitizeEventBatch,
  sanitizeIdentity,
  sanitizeTraitWrite,
  type Context,
} from "./sanitize.ts";

// Flagsmith's own limit for an events batch.
export const MAX_BODY_BYTES = 2_097_152;
const UPSTREAM_TIMEOUT_MS = 10_000;
const FORWARDED_REQUEST_HEADERS = ["x-environment-key", "flagsmith-sdk-user-agent", "user-agent"];
const FORWARDED_RESPONSE_HEADERS = ["content-type", "flagsmith-document-updated-at"];

export interface GatewayOptions extends Context {
  /** Flagsmith's base URL, e.g. http://localhost:8000 */
  upstream: string;
  /** Server-side local evaluation needs it; off unless asked for. */
  allowEnvironmentDocument?: boolean;
  /** "*" or the exact origins browsers may call from. */
  allowedOrigins?: "*" | string[];
}

class HttpError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

function readBody(req: IncomingMessage): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const tooLarge = () => new HttpError(413, "Failed to buffer the request body: length limit exceeded");
    if (Number(req.headers["content-length"] ?? 0) > MAX_BODY_BYTES) {
      req.resume();
      reject(tooLarge());
      return;
    }
    const chunks: Buffer[] = [];
    let size = 0;
    req.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size <= MAX_BODY_BYTES) chunks.push(chunk);
    });
    req.on("error", reject);
    req.on("end", () => {
      if (size > MAX_BODY_BYTES) return reject(tooLarge());
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
      } catch {
        reject(new BadRequest("body must be valid JSON"));
      }
    });
  });
}

function send(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(body));
}

function applyCors(options: GatewayOptions, req: IncomingMessage, res: ServerResponse): void {
  const allowed = options.allowedOrigins ?? "*";
  const origin = req.headers.origin;
  if (allowed === "*") res.setHeader("access-control-allow-origin", "*");
  else if (origin && allowed.includes(origin)) {
    res.setHeader("access-control-allow-origin", origin);
    res.setHeader("vary", "origin");
  } else return;
  res.setHeader("access-control-allow-methods", "GET, POST, PUT, OPTIONS");
  res.setHeader("access-control-allow-headers", "content-type, x-environment-key, flagsmith-sdk-user-agent");
  res.setHeader("access-control-expose-headers", "flagsmith-document-updated-at");
  res.setHeader("access-control-max-age", "600");
}

/**
 * Sends the cleaned request upstream. With `rewrite`, the response body is
 * replaced by its result, so pseudonyms never reach the caller.
 */
async function forward(
  options: GatewayOptions,
  req: IncomingMessage,
  res: ServerResponse,
  path: string,
  body?: unknown,
  rewrite?: (json: unknown) => unknown,
): Promise<void> {
  const headers: Record<string, string> = {};
  for (const name of FORWARDED_REQUEST_HEADERS) {
    const value = req.headers[name];
    if (typeof value === "string") headers[name] = value;
  }
  if (body !== undefined) headers["content-type"] = "application/json";

  let upstream: Response;
  let text: string;
  try {
    upstream = await fetch(new URL(path, options.upstream), {
      method: req.method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      redirect: "manual",
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    });
    text = await upstream.text();
  } catch {
    // 502 is one of the statuses SDKs retry.
    throw new HttpError(502, "Flagsmith is unreachable");
  }

  for (const name of FORWARDED_RESPONSE_HEADERS) {
    const value = upstream.headers.get(name);
    if (value) res.setHeader(name, value);
  }
  if (rewrite) {
    // Error bodies can quote the pseudonymised input, so only the status is kept.
    if (!upstream.ok) return send(res, upstream.status, { detail: "Flagsmith rejected the request" });
    return send(res, upstream.status, rewrite(JSON.parse(text)));
  }
  res.writeHead(upstream.status);
  res.end(text);
}

async function route(options: GatewayOptions, req: IncomingMessage, res: ServerResponse): Promise<void> {
  const url = new URL(req.url ?? "/", "http://gateway");
  const path = url.pathname.replace(/\/?$/, "/");
  const { method } = req;

  if (method === "OPTIONS") {
    res.writeHead(204);
    res.end();
    return;
  }
  if (method === "GET" && path === "/health/") return send(res, 200, { status: "ok" });

  if (method === "GET" && path === "/api/v1/flags/") {
    const feature = url.searchParams.get("feature");
    const query = feature ? `?${new URLSearchParams({ feature })}` : "";
    return forward(options, req, res, `/api/v1/flags/${query}`);
  }

  if (method === "GET" && path === "/api/v1/identities/") {
    const raw = url.searchParams.get("identifier");
    const query = new URLSearchParams({ identifier: pseudonymiseIdentifier(options, raw) });
    for (const name of ["transient", "feature"]) {
      const value = url.searchParams.get(name);
      if (value !== null) query.set(name, value);
    }
    return forward(options, req, res, `/api/v1/identities/?${query}`, undefined, (json) =>
      restoreIdentifier(json, raw),
    );
  }

  if (method === "POST" && path === "/api/v1/identities/") {
    const body = await readBody(req);
    const clean = sanitizeIdentity(options, body);
    const raw =
      isObject(body) && typeof body.identifier === "string" && body.identifier ? body.identifier : null;
    return forward(options, req, res, "/api/v1/identities/", clean, (json) => restoreIdentifier(json, raw));
  }

  if (method === "POST" && path === "/api/v1/traits/") {
    const body = await readBody(req);
    const clean = sanitizeTraitWrite(options, body);
    // A refused trait is acknowledged so the app carries on.
    if (!clean) return send(res, 200, body);
    return forward(options, req, res, "/api/v1/traits/", clean, () => body);
  }

  if (method === "PUT" && path === "/api/v1/traits/bulk/") {
    const body = await readBody(req);
    if (!Array.isArray(body)) throw new BadRequest("body must be a list");
    const clean = body.flatMap((trait) => sanitizeTraitWrite(options, trait) ?? []);
    if (clean.length === 0) return send(res, 200, body);
    return forward(options, req, res, "/api/v1/traits/bulk/", clean, () => body);
  }

  if (method === "POST" && path === "/api/v1/events/") {
    const events = sanitizeEventBatch(options, await readBody(req));
    // Flagsmith rejects empty batches; answer for it so SDKs don't retry.
    if (events.length === 0) return send(res, 202, { accepted: 0, rejected: [] });
    return forward(options, req, res, "/api/v1/events", { events });
  }

  if (method === "GET" && path === "/api/v1/environment-document/" && options.allowEnvironmentDocument) {
    if (!String(req.headers["x-environment-key"] ?? "").startsWith("ser.")) {
      throw new HttpError(403, "A server-side environment key is required");
    }
    return forward(options, req, res, "/api/v1/environment-document/");
  }

  // Everything else, including the dashboard and the admin API, stays private.
  options.stats.add("blocked", "route");
  send(res, 404, { detail: "Not found" });
}

export function createGateway(options: GatewayOptions): Server {
  const server = createServer((req, res) => {
    applyCors(options, req, res);
    route(options, req, res).catch((error: unknown) => {
      if (res.headersSent) return res.end();
      if (error instanceof BadRequest) return send(res, 400, { detail: error.message });
      if (error instanceof HttpError) return send(res, error.status, { detail: error.message });
      // Never echo or log request contents: they are what we are protecting.
      console.error("chartsafe: unexpected error", error instanceof Error ? error.name : typeof error);
      send(res, 500, { detail: "Gateway error" });
    });
  });
  server.requestTimeout = 30_000;
  return server;
}
