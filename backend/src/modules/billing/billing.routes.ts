import { Router } from "express";
import { billingController } from "@/modules/billing/billing.controller";
import { authenticate } from "@/middlewares/authenticate";
import { validate } from "@/middlewares/validate";
import { recordPaymentSchema } from "@/modules/billing/billing.validation";

export const billingRouter = Router();

billingRouter.use(authenticate);

// Mounted under /patients/:patientId — see routes/index.ts.
billingRouter.post("/payments", validate(recordPaymentSchema), billingController.recordPayment);
billingRouter.get("/payments", billingController.listPayments);
billingRouter.get("/balance", billingController.getBalance);
