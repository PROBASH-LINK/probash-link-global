import { data } from "react-router";
import type { member } from "./platform";

export async function employmentLinks(client: Awaited<ReturnType<typeof member>>["client"], target: string | null, headers: Headers) {
  const result = await client.rpc("global_employment_inbox", { target });
  if (result.error && result.error.code !== "PGRST202") throw data("Employment reviews unavailable", { headers, status:503 });
  return (result.data ?? []) as { item:string; settlement:boolean }[];
}
