import {
  Form,
  Link,
  redirect,
  data,
  useLoaderData,
  useActionData,
  type LoaderFunctionArgs,
  type ActionFunctionArgs,
} from "react-router";
import { z } from "zod";
import { member, posted } from "../../.server/platform";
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
    setup: { factor: string; qr: string } | null = null,
  ) => data({ message, setup }, { status, headers });
  if (form.intent === "enroll") {
    const factors = await client.auth.mfa.listFactors();
    if (factors.error || factors.data.totp.length)
      return response("Use your enrolled authenticator.", 409);
    const r = await client.auth.mfa.enroll({
      factorType: "totp",
      friendlyName: "PROBASH LINK " + new Date().toISOString(),
      issuer: "PROBASH LINK GLOBAL",
    });
    if (r.error) return response("Enrollment unavailable.", 503);
    const qr = r.data.totp.qr_code;
    return response(
      "Scan the code with your authenticator, then verify a current code.",
      200,
      {
        factor: r.data.id,
        qr: qr.startsWith("data:image/svg+xml")
          ? qr
          : "data:image/svg+xml;charset=utf-8," + encodeURIComponent(qr),
      },
    );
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
  if (!result.error && new URL(request.url).searchParams.get("next") === "executive")
    return redirect("/executive", { headers });
  return response(
    result.error
      ? "Verification failed. Use a current authenticator code."
      : "MFA verified for this session.",
    result.error ? 403 : 200,
  );
}
export default function MFA() {
  const current = useLoaderData<typeof loader>(),
    r = useActionData<typeof action>();
  const factors = r?.setup
    ? [{ id: r.setup.factor, name: "New authenticator" }]
    : current.factors;
  return (
    <section className="wrap page narrow">
      <Link to="/workspace">← My workspaces</Link>
      <h1>Authenticator verification</h1>
      <p>
        {current.verified
          ? "This session has passed MFA."
          : "Executive approvals require an authenticator verification."}
      </p>
      {current.verified && <Link to="/account">Continue to profile and account setup</Link>}
      {r && <p role="status">{r.message}</p>}
      {r?.setup && (
        <img
          src={r.setup.qr}
          alt="Authenticator enrollment QR code"
          width="220"
          height="220"
        />
      )}
      {factors.length ? (
        <Form method="post">
          <label>
            Authenticator
            <select name="factor">
              {factors.map((f) => (
                <option value={f.id} key={f.id}>
                  {f.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Six-digit code
            <input
              name="code"
              autoComplete="one-time-code"
              inputMode="numeric"
              pattern="[0-9]{6}"
              maxLength={6}
              required
            />
          </label>
          <button className="button" name="intent" value="verify">
            Verify
          </button>
        </Form>
      ) : (
        <Form method="post">
          <button className="button" name="intent" value="enroll">
            Set up authenticator
          </button>
        </Form>
      )}
    </section>
  );
}
