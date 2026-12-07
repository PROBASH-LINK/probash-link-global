import { redirect, type LoaderFunctionArgs } from "react-router";
import { session } from "../../.server/platform";
import { signInDestination } from "../../.server/sign-in-destination";
export async function loader({ request }: LoaderFunctionArgs) {
  const { client, headers } = session(request);
  const params = new URL(request.url).searchParams;
  if (params.has("error")) return redirect("/login?reason=oauth", { headers });
  const code = params.get("code");
  if (!client || !code) return redirect("/login?reason=oauth", { headers });
  const { data: result, error } = await client.auth.exchangeCodeForSession(code);
  if (error || !result.user) return redirect("/login?reason=oauth", { headers });
  return redirect(await signInDestination(client, result.user, headers, "/track",request), { headers });
}
