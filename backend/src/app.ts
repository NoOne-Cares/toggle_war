import express from "express";
import cors from "cors";
import helmet from "helmet";
import morgan from "morgan";
import swaggerUi from "swagger-ui-express";
import { router } from "@/routes";
import { openapiDocument } from "@/docs/swagger";
import { errorHandler, notFoundHandler } from "@/middlewares/error-handler";
import { requestContextMiddleware } from "@/lib/request-context";
import { razorpayWebhookHandler } from "@/modules/subscription/subscription.routes";

export const app = express();

// Behind one load balancer hop (ALB/CloudFront), so req.ip is the client's
// address rather than the proxy's — audit logs and sessions record it.
app.set("trust proxy", 1);

app.use(helmet());
app.use(cors());
// Before express.json(): Razorpay signs the raw body, so this route must
// receive it unparsed.
app.post("/api/v1/webhooks/razorpay", ...razorpayWebhookHandler);
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
// After the body parsers: their stream callbacks run outside any
// AsyncLocalStorage context, so a store opened before them would be lost.
app.use(requestContextMiddleware);
app.use(morgan("dev"));

app.use("/api/v1/docs", swaggerUi.serve, swaggerUi.setup(openapiDocument));
app.use("/api/v1", router);

app.use(notFoundHandler);
app.use(errorHandler);
