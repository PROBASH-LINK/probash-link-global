import { redirect, type LoaderFunctionArgs } from "react-router";
import { session } from "../../.server/platform";
export async function loader({ request }: LoaderFunctionArgs) {
  const { client, headers } = session(request);
  const params = new URL(request.url).searchParams;
  if (params.has("error")) return redirect("/login?reason=oauth", { headers });
  const code = params.get("code");
  if (!client || !code) return redirect("/login", { headers });
  const { error } = await client.auth.exchangeCodeForSession(code);
  return redirect(error ? "/login?reason=oauth" : "/track", { headers });
}
