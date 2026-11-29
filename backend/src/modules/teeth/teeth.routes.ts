import { Router } from "express";
import { authenticate } from "@/middlewares/authenticate";
import { allTeeth } from "@/lib/tooth";

// A pure reference table (no DB, no org-scoping) — the full valid FDI tooth
// code catalog with quadrant/dentitionType/Palmer-letter labels, so a
// frontend tooth picker (e.g. "Upper Left: A B C D E" for primary teeth)
// can be driven from this instead of hardcoding the FDI scheme itself.
export const teethRouter = Router();
teethRouter.use(authenticate);

teethRouter.get("/reference", (_req, res) => {
  res.json({ data: allTeeth() });
});
