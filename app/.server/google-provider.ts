import { authConfigured } from "./platform";

let cached: { url: string; until: number; enabled: boolean } | undefined;

export async function googleEnabled() {
  if (!authConfigured()) return false;
  const url = process.env.SUPABASE_URL!;
  if (cached?.url === url && cached.until > Date.now()) return cached.enabled;
  try {
    const response = await fetch(url + "/auth/v1/settings", {
      headers: { apikey: process.env.SUPABASE_PUBLISHABLE_KEY! },
      redirect: "error",
      signal: AbortSignal.timeout(2500),
    });
    if (!response.ok) return false;
    const settings = await response.json();
    const enabled = settings?.external?.google === true;
    cached = { url, until: Date.now() + 60000, enabled };
    return enabled;
  } catch {
    return false;
  }
}
