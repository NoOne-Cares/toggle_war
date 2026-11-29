import { z } from "zod";

export const platformLoginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

export const platformRefreshSchema = z.object({
  refreshToken: z.string().min(10),
});

export const platformLogoutSchema = z.object({
  refreshToken: z.string().min(10),
});

export type PlatformLoginInput = z.infer<typeof platformLoginSchema>;
