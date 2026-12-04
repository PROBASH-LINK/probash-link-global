import {
  Form,
  Link,
  useLoaderData,
  useActionData,
  data,
  redirect,
  type ActionFunctionArgs,
  type LoaderFunctionArgs,
} from "react-router";
import { authConfigured, posted, session } from "../../.server/platform";
export function loader({ request }: LoaderFunctionArgs) {
  return {
    available: authConfigured(),
    interrupted: new URL(request.url).searchParams.get("reason") === "oauth",
  };
}
export async function action({ request }: ActionFunctionArgs) {
  await posted(request);
  const { client, headers } = session(request);
  if (!client)
    return data(
      { error: "Isolated authentication is unavailable." },
      { status: 503, headers },
    );
  const { data: result, error } = await client.auth.signInWithOAuth({
    provider: "google",
    options: { redirectTo: "http://localhost:5175/auth/callback" },
  });
  if (error || !result.url)
    return data(
      { error: "Google sign-in is unavailable." },
      { status: 503, headers },
    );
  return redirect(result.url, { headers });
}
export default function Login() {
  const { available, interrupted } = useLoaderData<typeof loader>(),
    result = useActionData<typeof action>();
  return (
    <section className="wrap page narrow">
      <p className="eyebrow">Identity & access</p>
      <h1>Secure login</h1>
      <p className="lead">
        Sign in to track applications and access the workspaces assigned to your
        account.
      </p>
      {interrupted && <p role="alert">Google sign-in was interrupted. Return to this page to try again.</p>}
      <Form method="post">
        <button className="button" disabled={!available}>
          Continue with Google
        </button>
        {!available && (
          <p className="notice">
            Sign-in is unavailable until the isolated development identity
            service is connected.
          </p>
        )}
        {result && <p role="alert">{result.error}</p>}
      </Form>
      <Link to="/contact">Contact support →</Link>
    </section>
  );
}
