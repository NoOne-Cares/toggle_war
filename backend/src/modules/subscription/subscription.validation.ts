import { z } from "zod";

export const checkoutSchema = z.object({
  planCode: z.enum(["pro", "pro_plus"]),
});

export const buyAddonSchema = z.object({
  addonCode: z.string().min(1),
  quantity: z.number().int().min(1).max(100).default(1),
});

export const pricingQuerySchema = z.object({
  country: z
    .string()
    .length(2)
    .regex(/^[A-Za-z]{2}$/)
    .optional(),
});

export type CheckoutInput = z.infer<typeof checkoutSchema>;
export type BuyAddonInput = z.infer<typeof buyAddonSchema>;
