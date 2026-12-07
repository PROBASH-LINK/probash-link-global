import { Resolver } from "node:dns/promises";
import { session } from "./platform";

const dns = new Resolver({ timeout: 1200, tries: 1 });
async function ownershipRecords(hostname: string) {
  try {
    const records = await dns.resolveTxt("_probash-link." + hostname);
    return records.map(parts => parts.join(""));
  } catch {
    return [];
  }
}

export async function ownsBrandDomain(hostname: string, token: string) {
  return (await ownershipRecords(hostname)).includes("probash-link=" + token);
}

export async function publicBrand(request: Request) {
  const url = new URL(request.url);
  if (url.protocol !== "https:" || !/^[a-z0-9.-]+\.[a-z]{2,63}$/.test(url.hostname)) return null;
  // Public branding does not consume the visitor's cookies or forwarded host headers.
  const { client } = session(new Request(url.origin));
  if (!client) return null;
  const { data, error } = await client.rpc("global_brand_lookup", { domain_name: url.hostname });
  if (error || !Array.isArray(data) || !data.length) return null;
  const records = new Set(await ownershipRecords(url.hostname));
  const matches = data.filter((brand: { token:string; label:string }) =>
    brand && typeof brand.label === "string" && typeof brand.token === "string" && records.has("probash-link=" + brand.token));
  return matches.length === 1 ? String(matches[0].label) : null;
}
