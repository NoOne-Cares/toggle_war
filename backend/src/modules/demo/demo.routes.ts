import { NextFunction, Request, Response, Router } from "express";
import { redis } from "@/lib/redis";
import { AppError } from "@/middlewares/error-handler";
import { demoService } from "@/modules/demo/demo.service";

const WINDOW_SECONDS = 60 * 60;
const startsPerHour = () => Number(process.env.DEMO_STARTS_PER_HOUR ?? 5);

// Per address. If Redis is unavailable the request fails rather than running
// unlimited.
async function limitDemoStarts(req: Request, res: Response, next: NextFunction) {
  try {
    const key = `demo-start:${req.ip}`;
    const results = await redis.multi().incr(key).expire(key, WINDOW_SECONDS, "NX").exec();
    const [error, count] = results?.[0] ?? [new Error("Redis unavailable"), 0];
    if (error) throw error;
    if (Number(count) > startsPerHour()) {
      res.setHeader("Retry-After", String(WINDOW_SECONDS));
      next(new AppError("Too many demos from this address. Try again in an hour.", 429));
      return;
    }
    next();
  } catch (err) {
    next(err);
  }
}

export const demoRouter = Router();

// Public by design, like /auth/register: there is no account yet.
demoRouter.post("/start", limitDemoStarts, async (req, res, next) => {
  try {
    const result = await demoService.start({ userAgent: req.headers["user-agent"], ip: req.ip });
    res.status(201).json({ data: result });
  } catch (err) {
    next(err);
  }
});
