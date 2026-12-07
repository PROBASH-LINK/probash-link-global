import {
  createServerClient,
  parseCookieHeader,
  serializeCookieHeader,
} from "@supabase/ssr";
import { createHmac } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { Pool } from "pg";
import type { Catalog } from "../config/services";
import { data, redirect } from "react-router";
import { saveApplicationReturn } from "./application-return";
import { ownOrigin, permittedOrigin } from "./release-origin";

if (process.env.VERCEL !== "1" && existsSync(".env.local")) process.loadEnvFile(".env.local");
export function authConfigured() {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_PUBLISHABLE_KEY;
  if (process.env.VERCEL === "1" && process.env.VERCEL_ENV !== "preview") return false;
  if (process.env.VERCEL !== "1" && url === "http://127.0.0.1:55431") return Boolean(key);
  return url === "https://sbrgxhsbpvtatayizjbg.supabase.co" &&
    Boolean(key?.startsWith("sb_publishable_"));
}
export function session(request: Request) {
  const headers = new Headers({
    "Cache-Control": "private, no-store",
    "Referrer-Policy": "no-referrer",
  });
  if (!authConfigured() || (process.env.VERCEL === "1" && !permittedOrigin(request))) return { client: null, headers };
  const cookies = new Map(
    parseCookieHeader(request.headers.get("Cookie") ?? "").map((c) => [
      c.name,
      c.value,
    ]),
  );
  const client = createServerClient(
    process.env.SUPABASE_URL!,
    process.env.SUPABASE_PUBLISHABLE_KEY!,
    {
      cookies: {
        getAll: () => Array.from(cookies, ([name, value]) => ({ name, value })),
        setAll: (entries) => {
          for (const { name, value, options } of entries) {
            cookies.set(name, value);
            headers.append(
              "Set-Cookie",
              serializeCookieHeader(name, value, {
                ...options,
                httpOnly: true,
                secure: process.env.VERCEL === "1" || options.secure,
                sameSite: "lax",
                path: "/",
              }),
            );
          }
        },
      },
    },
  );
  return { client, headers };
}
export async function member(request: Request) {
  const { client, headers } = session(request);
  if (!client) throw redirect("/login?reason=unavailable", { headers });
  const {
    data: { user },
    error,
  } = await client.auth.getUser();
  if (error || !user) {saveApplicationReturn(request,headers);throw redirect("/login", { headers });}
  if (!user.email_confirmed_at) throw redirect("/login?reason=confirm_email", { headers });
  return { client, headers, user };
}
let pool: Pool | undefined;
let rateSecret: string | undefined;
function localPool() {
  if (process.env.VERCEL === "1") throw data("Local database unavailable", { status: 503 });
  if (!pool) {
    const settings = JSON.parse(
      readFileSync(".local/runtime.json", "utf8"),
    ) as { password: string; throttle: string };
    rateSecret = settings.throttle;
    pool = new Pool({
      host: "127.0.0.1",
      port: 55435,
      database: "postgres",
      user: "global_public_web",
      password: settings.password,
      max: 4,
      idleTimeoutMillis: 5000,
      connectionTimeoutMillis: 2000,
    });
    pool.on("error", () =>
      console.error("Local database connection interrupted"),
    );
  }
  return pool;
}
export async function catalog(request: Request): Promise<Catalog> {
  const { client } = session(request);
  if (client) {
    const { data: result, error } = await client.rpc("global_catalog");
    if (error) throw data("Catalog temporarily unavailable", { status: 503 });
    return result as Catalog;
  }
  try {
    return (
      await localPool().query("select public.global_catalog() as catalog")
    ).rows[0].catalog;
  } catch {
    throw data("Catalog temporarily unavailable", { status: 503 });
  }
}
export type OepRegistry = {
  retrievedAt: string | null;
  recordCount: number;
  total: number;
  statuses: string[];
  rows: { rl: string; name: string; address: string; phone: string | null; status: string; validityText: string }[];
};
export async function oepRegistry(request: Request, filters: {
  query: string;
  status_filter: string;
  validity: string;
  page: number;
}): Promise<OepRegistry | null> {
  try {
    if (process.env.VERCEL !== "1" && permittedOrigin(request) !== null) {
      const result = await localPool().query<{ registry: OepRegistry }>(
        "select public.global_search_oep_registry($1,$2,$3,$4) as registry",
        [filters.query, filters.status_filter, filters.validity, filters.page],
      );
      return result.rows[0]?.registry ?? null;
    }
    if (process.env.PLG_OEP_REGISTRY_HOSTED_ENABLED !== "1") return null;
    const { client } = session(request);
    if (!client) return null;
    const { data: result, error } = await client.rpc("global_search_oep_registry", filters);
    return error ? null : result as OepRegistry;
  } catch {
    return null;
  }
}

export function contactIntakeAvailable(request: Request) {
  return process.env.VERCEL !== "1" && process.env.NODE_ENV !== "production"
    && permittedOrigin(request) !== null && existsSync(".local/runtime.json");
}

export async function contact(request: Request, p: {
  key: string;
  topic: string;
  email: string;
  subject: string;
}) {
  // This restricted intake pool is exclusively for the loopback development site.
  // A deployed adapter must supply a trusted ingress rate key and isolated database.
  if (!contactIntakeAvailable(request))
    throw data("Contact intake is awaiting its isolated server connection.", {
      status: 503,
    });
  const db = localPool();
  const bucket = createHmac("sha256", rateSecret!)
    .update("local-preview")
    .digest("hex");
  await db.query("select global_private.contact_submit($1,$2,$3,$4,$5)", [
    p.key,
    bucket,
    p.topic,
    p.email,
    p.subject,
  ]);
}
export async function posted(request: Request) {
  if (!ownOrigin(request)) throw data("Origin unavailable", { status: 403 });
  if (
    !request.headers
      .get("content-type")
      ?.startsWith("application/x-www-form-urlencoded")
  )
    throw data("Unsupported form", { status: 415 });
  const bytes = await readBody(request, 32768);
  return Object.fromEntries(new URLSearchParams(bytes.toString("utf8")));
}
export async function readBody(request: Request, limit: number) {
  const reader = request.body?.getReader();
  if (!reader) throw data("Empty form", { status: 400 });
  let size = 0;
  const chunks: Uint8Array[] = [];
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > limit) {
        await reader.cancel();
        throw data("Form too large", { status: 413 });
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  return Buffer.concat(chunks);
}
