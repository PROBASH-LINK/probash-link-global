import { data } from "react-router";

export function permittedOrigin(request: Request) {
  const origin = new URL(request.url).origin;
  if (process.env.VERCEL !== "1") {
    return ["http://localhost:5175", "http://127.0.0.1:5175"].includes(origin) ? origin : null;
  }
  const configured = process.env.PLG_PREVIEW_ORIGIN;
  if (process.env.VERCEL_ENV !== "preview" || !origin.startsWith("https:") || configured !== origin) return null;
  return origin;
}

export function ownOrigin(request: Request) {
  const origin = permittedOrigin(request);
  return origin !== null && request.headers.get("Origin") === origin;
}

export function authCallback(request: Request) {
  const origin = permittedOrigin(request);
  if (!origin) throw data("Authentication origin unavailable.", {status: 403});
  return origin + "/auth/callback";
}
