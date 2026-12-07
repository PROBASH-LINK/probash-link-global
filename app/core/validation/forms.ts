import { z } from "zod";
export const contactInput = z.object({
  key: z.uuid(),
  topic: z.enum(["support", "subscription", "partnership"]),
  email: z.email().max(254),
  subject: z.string().trim().min(4).max(140),
  consent: z.literal("yes"),
});
export const applicationInput = z.object({
  id: z.uuid(),
  statement: z.string().trim().min(10).max(3000),
});
export const serviceInput = z.object({
  key: z.uuid(),
  title: z.string().trim().min(4).max(140),
  detail: z.string().trim().min(10).max(3000),
});
