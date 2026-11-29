import { NextFunction, Request, Response } from "express";
import { logger } from "@/lib/logger";

export class AppError extends Error {
  statusCode: number;
  // Optional structured detail for 4xx responses — e.g. per-field errors
  // from lab case specification validation (see lab.specs.ts).
  details?: unknown;

  constructor(message: string, statusCode = 500, details?: unknown) {
    super(message);
    this.statusCode = statusCode;
    this.details = details;
  }
}

export function notFoundHandler(req: Request, res: Response) {
  res.status(404).json({ error: `Route not found: ${req.originalUrl}` });
}

// express.json()/express.urlencoded() (body-parser under the hood) throw a
// SyntaxError for a malformed request body — a client mistake, not a server
// fault — but it isn't an AppError, so without this check it fell through
// to the generic 500 branch below and got logged as a server error. Body-
// parser marks it with `type: "entity.parse.failed"` and `status: 400`;
// checked structurally (not just `instanceof SyntaxError`) since a handler
// could theoretically throw an unrelated SyntaxError of its own.
function isBodyParseError(err: unknown): err is SyntaxError & { status: number; type: string } {
  return (
    err instanceof SyntaxError &&
    "status" in err &&
    (err as { status?: unknown }).status === 400 &&
    "type" in err &&
    typeof (err as { type?: unknown }).type === "string" &&
    (err as { type: string }).type.startsWith("entity.parse")
  );
}

export function errorHandler(
  err: Error,
  _req: Request,
  res: Response,
  _next: NextFunction,
) {
  if (isBodyParseError(err)) {
    res.status(400).json({ error: "Request body is not valid JSON" });
    return;
  }

  const statusCode = err instanceof AppError ? err.statusCode : 500;

  if (statusCode >= 500) {
    logger.error(err.message, { stack: err.stack });
  }

  res.status(statusCode).json({
    error: statusCode >= 500 ? "Internal server error" : err.message,
    ...(statusCode < 500 && err instanceof AppError && err.details !== undefined && { details: err.details }),
  });
}
