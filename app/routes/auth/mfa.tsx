import { useLabel } from "../../components/Language";
import {
  Form,
  Link,
  redirect,
  data,
  useFetcher,
  useNavigation,
  useLoaderData,
  useActionData,
  type LoaderFunctionArgs,
  type ActionFunctionArgs,
} from "react-router";
import { z } from "zod";
import { authenticatorImage } from "../../.server/authenticator-qr";
import { member, posted } from "../../.server/platform";
export const headers = () => ({
  "Cache-Control": "private, no-store",
  "Referrer-Policy": "no-referrer",
});

export async function loader({ request }: LoaderFunctionArgs) {
  const { client, headers } = await member(request);
  const [level, list] = await Promise.all([
    client.auth.mfa.getAuthenticatorAssuranceLevel(),
    client.auth.mfa.listFactors(),
  ]);
  if (level.error || list.error)
    throw data("MFA status unavailable", { status: 503, headers });
  return data(
    {
      verified: level.data.currentLevel === "aal2",
      factors: list.data.all
        .filter((f) => f.factor_type === "totp" && f.status === "verified")
        .map((f) => ({ id: f.id, name: f.friendly_name ?? "Authenticator" })),
    },
    { headers },
  );
}
export async function action({ request }: ActionFunctionArgs) {
  const form = await posted(request);
  const { client, headers } = await member(request);
  const response = (
    message: string,
    status: number,
    setup: { factor: string; qr: string | null; secret: string } | null = null,
  ) => data({ message, setup }, { status, headers });
  if (form.intent === "enroll") {
    const factors = await client.auth.mfa.listFactors();
    if (factors.error) return response("Authenticator status unavailable.", 503);
    if (factors.data.totp.length)
      return response("Use your enrolled authenticator.", 409);
    const r = await client.auth.mfa.enroll({
      factorType: "totp",
      friendlyName: "PROBASH LINK " + new Date().toISOString(),
      issuer: "PROBASH LINK GLOBAL",
    });
    if (r.error) return response("Enrollment unavailable.", 503);
    const { qr_code: image, secret } = r.data.totp;
    if (!secret) return response("Enrollment unavailable.", 503);
    return response("Add this account to your authenticator, then verify a current code.", 200, {
      factor: r.data.id, qr: authenticatorImage(image), secret,
    });
  }
  const code = z
    .string()
    .regex(/^\d{6}$/)
    .safeParse(form.code);
  const factor = z.uuid().safeParse(form.factor);
  if (form.intent !== "verify" || !code.success || !factor.success)
    return response("Enter the six-digit authenticator code.", 400);
  const result = await client.auth.mfa.challengeAndVerify({
    factorId: factor.data,
    code: code.data,
  });
  if (result.error)
    return response("Verification failed. Use a current authenticator code.", 403);
  const next = new URL(request.url).searchParams.get("next");
  return redirect(next === "executive" ? "/executive" : "/auth/mfa", { headers });
}
export default function MFA() {
  const text = useLabel();
  const current = useLoaderData<typeof loader>(),
    r = useActionData<typeof action>();
  const navigation = useNavigation();
  const verification = useFetcher<typeof action>();
  const setup = !current.verified && !current.factors.length ? r?.setup : null;
  const factors = setup
    ? [{ id: setup.factor, name: text("New authenticator") }]
    : current.factors;
  return (
    <section className="wrap page narrow">
      <Link to="/workspace">← {text("My workspaces")}</Link>
      <h1>{text("Authenticator verification")}</h1>
      <p>
        {current.verified
          ? text("This session has passed MFA.")
          : text("Executive approvals require an authenticator verification.")}
      </p>
      {current.verified && <Link to="/account">{text("Continue to profile and account setup")}</Link>}
      {verification.data ? <p role="status">{text(verification.data.message)}</p> :
        r && !current.verified && <p role="status">{text(r.message)}</p>}
      {setup && (
        <>
          {setup.qr && <img
            src={setup.qr}
            alt={text("Scan with your authenticator app")}
            width="220"
            height="220"
            style={{ backgroundColor: "white", padding: 12, maxWidth: "100%", height: "auto" }}
          />}
          <details>
            <summary>{text("Enter a setup key manually")}</summary>
            <p>{text("In your authenticator app, add a time-based key for your PROBASH LINK GLOBAL account. Enter this private setup key there. Keep it to yourself.")}</p>
            <code style={{ overflowWrap: "anywhere" }}>{setup.secret}</code>
          </details>
        </>
      )}
      {current.verified ? null : factors.length ? (
        <verification.Form method="post">
          <label>{text("Authenticator")}<select name="factor">
              {factors.map((f) => (
                <option value={f.id} key={f.id}>
                  {f.name}
                </option>
              ))}
            </select>
          </label>
          <label>{text("Six-digit code")}<input
              name="code"
              autoComplete="one-time-code"
              inputMode="numeric"
              pattern="[0-9]{6}"
              maxLength={6}
              required
            />
          </label>
          <button className="button" name="intent" value="verify" disabled={verification.state !== "idle"}>{text("Verify")}</button>
        </verification.Form>
      ) : (
        <Form method="post">
          <button className="button" name="intent" value="enroll" disabled={navigation.state !== "idle"}>{text("Set up authenticator")}</button>
        </Form>
      )}
    </section>
  );
}
