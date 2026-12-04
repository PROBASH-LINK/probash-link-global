import { redirect, type LoaderFunctionArgs } from "react-router";
import { session } from "../../.server/platform";
export async function loader({ request }: LoaderFunctionArgs) {
  const { client, headers } = session(request);
  const code = new URL(request.url).searchParams.get("code");
  if (!client || !code) return redirect("/login", { headers });
  const { error } = await client.auth.exchangeCodeForSession(code);
  return redirect(error ? "/login" : "/track", { headers });
}
