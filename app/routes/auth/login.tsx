import { authCallback } from "../../.server/release-origin";
import { useLabel } from "../../components/Language";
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
import { signInDestination } from "../../.server/sign-in-destination";
import { googleEnabled } from "../../.server/google-provider";

export const headers = () => ({
  "Cache-Control": "private, no-store",
  "Referrer-Policy": "no-referrer",
});

export async function loader({ request }: LoaderFunctionArgs) {
  const reason = new URL(request.url).searchParams.get("reason");
  const { client, headers } = session(request);
  if (reason === null && client) {
    const { data: { user }, error } = await client.auth.getUser();
    if (!error && user) {
      return redirect(await signInDestination(client, user, headers, "/account", request), { headers });
    }
  }
  return data({
    available: authConfigured(),
    google: await googleEnabled(),
    reason,
  }, { headers });
}
export async function action({ request }: ActionFunctionArgs) {
  const form = await posted(request);
  const { client, headers } = session(request);
  if (!client)
    return data(
      { error: "Isolated authentication is unavailable." },
      { status: 503, headers },
    );
  if (form.intent === "password" || form.intent === "email_link") {
    const email = form.email?.trim();
    if (
      !email ||
      email.length > 254 ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
    )
      return data(
        { error: "Enter a valid email address." },
        { status: 400, headers },
      );
    if (form.intent === "password") {
      if (!form.password || form.password.length > 1024)
        return data(
          { error: "Enter your password." },
          { status: 400, headers },
        );
      const result = await client.auth.signInWithPassword({
        email,
        password: form.password,
      });
      return result.error || !result.data.user
        ? data(
            { error: result.error?.code === "email_not_confirmed" ? "Open the verification email, then sign in again." : "Unable to sign in with those details." },
            { status: 403, headers },
          )
        : redirect(await signInDestination(client, result.data.user, headers, "/account",request), { headers });
    }
    await client.auth.signInWithOtp({
      email,
      options: {
        shouldCreateUser: false,
        emailRedirectTo: authCallback(request),
      },
    });
    return data(
      {
        error:
          "If this account can receive sign-in email, check your inbox in this browser.",
      },
      { headers },
    );
  }
  if (!(await googleEnabled())) return data({ error: "Google sign-in is currently unavailable. Use email sign-in." }, { status: 503, headers });
  const { data: result, error } = await client.auth.signInWithOAuth({
    provider: "google",
    options: { redirectTo: authCallback(request) },
  });
  if (error || !result.url)
    return data(
      { error: "Google sign-in is unavailable." },
      { status: 503, headers },
    );
  return redirect(result.url, { headers });
}
export default function Login() {
  const text = useLabel();
  const { available, google, reason } = useLoaderData<typeof loader>(),
    result = useActionData<typeof action>();
  return (
    <section className="wrap page narrow">
      <p className="eyebrow">{text("Identity & access")}</p>
      <h1>{text(reason === "reauth" ? "Sign in again" : "Secure login")}</h1>
      <p className="lead">{text("Sign in to track applications and access the workspaces assigned to your account.")}</p>
      {reason === "confirm_email" && <p role="status">{text("Open the verification email for your account, then return to sign in.")}</p>}
      {reason === "invite" && (
        <p role="status">{text("Continue with your invited email address to sign in.")}</p>
      )}
      {reason === "invite_expired" && (
        <p role="alert">{text("The email link has expired. Request a fresh sign-in link.")}</p>
      )}
      {reason === "oauth" && (
        <p role="alert">{text("Google sign-in was interrupted. Return to this page to try again.")}</p>
      )}
      <Form method="post">
        <button className="button" disabled={!google}>{text("Continue with Google")}</button>
        {available && !google && <p>{text("Google sign-in is currently unavailable. Use email sign-in below.")}</p>}
        {!available && (
          <p className="notice">{text("Sign-in is unavailable until the isolated development identity service is connected.")}</p>
        )}
        {result && <p role="alert">{text(result.error)}</p>}
      </Form>
      {available && (
        <>
          <h2>{text("Email sign-in")}</h2>
          <Form method="post">
            <label>{text("Email")}<input
                type="email"
                name="email"
                autoComplete="username"
                required
              />
            </label>
            <label>{text("Password")}<input
                type="password"
                name="password"
                autoComplete="current-password"
              />
            </label>
            <button name="intent" value="password">{text("Sign in with password")}</button>
            <button name="intent" value="email_link">{text("Email a sign-in or recovery link")}</button>
          </Form>
        </>
      )}
      <Link to="/contact">{text("Contact support")} →</Link>
    </section>
  );
}
