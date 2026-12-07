import { useLabel, LocalText } from "../../components/Language";
import { authCallback } from "../../.server/release-origin";
import {
  Form,
  Link,
  data,
  redirect,
  useActionData,
  useLoaderData,
  type ActionFunctionArgs,
  type LoaderFunctionArgs,
} from "react-router";
import { z } from "zod";
import { member, posted } from "../../.server/platform";

import { googleEnabled } from "../../.server/google-provider";

export async function loader({ request }: LoaderFunctionArgs) {
  const { client, user, headers } = await member(request);
  const proof = await client.rpc("global_account_step_up");
  if (proof.error)
    throw data("Security settings unavailable", { status: 503, headers });
  return data(
    {
      ready: proof.data === true,
      google: await googleEnabled(),
      providers: (user.identities ?? []).map((i) => i.provider),
    },
    { headers },
  );
}
export async function action({ request }: ActionFunctionArgs) {
  const fields = await posted(request);
  const { client, headers, user } = await member(request);
  const msg = (message: string, status = 200) =>
    data({ message }, { headers, status });
  const proof = await client.rpc("global_account_step_up");
  if (proof.error || proof.data !== true)
    return msg(
      "Sign in again and verify your authenticator within ten minutes.",
      403,
    );
  const callback = authCallback(request);
  if (fields.intent === "email") {
    const email = z.email().max(254).safeParse(fields.email);
    if (!email.success) return msg("Enter a valid email address.", 400);
    const authorization = await client.rpc("global_request_my_email", {
      new_email: email.data,
    });
    if (authorization.error) return msg("Email change unavailable.", 409);
    const r = await client.auth.updateUser(
      { email: email.data },
      { emailRedirectTo: callback },
    );
    return r.error
      ? msg("Unable to start email verification.", 400)
      : msg("Check both email addresses for the confirmation links.");
  }
  if (fields.intent === "nonce") {
    const r = await client.auth.reauthenticate();
    return r.error
      ? msg("Verification code unavailable.", 400)
      : msg("Check your verified email for the password verification code.");
  }
  if (fields.intent === "password") {
    if (
      !z.string().min(12).max(72).safeParse(fields.password).success ||
      !/^\d{6,10}$/.test(fields.nonce ?? "")
    )
      return msg(
        "Enter a password of 12–72 characters and the emailed verification code.",
        400,
      );
    const r = await client.auth.updateUser({
      password: fields.password,
      nonce: fields.nonce,
    });
    return r.error
      ? msg("Password update failed. Request a new code and try again.", 400)
      : msg("Password updated.");
  }
  if (fields.intent === "link_google") {
    if (!(await googleEnabled())) return msg("Google linking is currently unavailable.", 503);
    const r = await client.auth.linkIdentity({
      provider: "google",
      options: { redirectTo: callback, skipBrowserRedirect: true },
    });
    if (r.error || !r.data.url)
      return msg(
        "Google linking is unavailable on this development project.",
        503,
      );
    return redirect(r.data.url, { headers });
  }
  if (fields.intent === "unlink_google") {
    const own = user.identities ?? [];
    const google = own.find((i) => i.provider === "google");
    if (!google || !own.some((i) => i.provider === "email"))
      return msg(
        "Keep a verified email sign-in method before unlinking Google.",
        409,
      );
    const r = await client.auth.unlinkIdentity(google);
    return r.error
      ? msg("Unable to unlink Google.", 409)
      : msg("Google identity unlinked.");
  }
  return msg("Unknown security action.", 400);
}
export default function Credentials() {
  const operationalLabel = useLabel();
  const { ready, providers, google } = useLoaderData<typeof loader>(),
    result = useActionData<typeof action>();
  return (
    <section className="wrap page narrow">
      <Link to="/account"><LocalText value={"← Profile & security"} /></Link>
      <h1><LocalText value={"Sign-in and recovery"} /></h1>
      {result && <p role="status">{operationalLabel(result.message ?? "")}</p>}
      {!ready ? (
        <>
          <p>
            <LocalText value={"For a credential change, sign in again and verify your authenticator within ten minutes."} />
          </p>
          <Link to="/login?reason=reauth"><LocalText value={"Sign in again"} /></Link> ·{" "}
          <Link to="/auth/mfa"><LocalText value={"Verify authenticator"} /></Link>
        </>
      ) : (
        <>
          <h2><LocalText value={"Change email"} /></h2>
          <Form method="post">
            <label>
              <LocalText value={"New email"} />
              <input name="email" type="email" autoComplete="off" required />
            </label>
            <button name="intent" value="email">
              <LocalText value={"Send verification"} />
            </button>
          </Form>
          <h2><LocalText value={"Change password"} /></h2>
          <Form method="post">
            <button name="intent" value="nonce">
              <LocalText value={"Email a verification code"} />
            </button>
          </Form>
          <Form method="post">
            <label>
              <LocalText value={"Verification code"} />
              <input
                name="nonce"
                autoComplete="one-time-code"
                inputMode="numeric"
                required
              />
            </label>
            <label>
              <LocalText value={"New password"} />
              <input
                name="password"
                type="password"
                autoComplete="new-password"
                minLength={12}
                maxLength={72}
                required
              />
            </label>
            <button name="intent" value="password">
              <LocalText value={"Save password"} />
            </button>
          </Form>
          <h2><LocalText value={"Google account"} /></h2>
          <Form method="post">
            {providers.includes("google") ? (
              <button
                name="intent"
                value="unlink_google"
                disabled={!providers.includes("email")}
              >
                <LocalText value={"Unlink Google"} />
              </button>
            ) : (
              <button name="intent" value="link_google" disabled={!google}>
                <LocalText value={"Link Google account"} />
              </button>
            )}
          </Form>
        </>
      )}
      <p>
        <LocalText value={"To recover a password, use the email sign-in link on the login page, then verify your authenticator."} />
      </p>
    </section>
  );
}
