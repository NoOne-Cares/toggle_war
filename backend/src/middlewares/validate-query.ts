import { NextFunction, Request, Response } from "express";
import { ZodType } from "zod";

// Query-string counterpart of validate(); the parsed result goes to
// res.locals.query because req.query is a getter-backed ParsedQs.
export function validateQuery(schema: ZodType) {
  return (req: Request, res: Response, next: NextFunction) => {
    const result = schema.safeParse(req.query);
    if (!result.success) {
      res.status(400).json({ error: "Validation failed", details: result.error.flatten() });
      return;
    }
    res.locals.query = result.data;
    next();
  };
}
