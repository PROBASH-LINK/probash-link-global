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
export function ownOrigin(request: Request) {
  const host = new URL(request.url).origin;
  return (
    request.headers.get("Origin") === host &&
    ["http://localhost:5175", "http://127.0.0.1:5175"].includes(host)
  );
}
