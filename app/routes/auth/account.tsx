import { useLabel, LocalText } from "../../components/Language";
import {
  Form,
  Link,
  data,
  redirect,
  useActionData,
  useFetcher,
  useLoaderData,
  type ActionFunctionArgs,
  type LoaderFunctionArgs,
} from "react-router";
import { z } from "zod";
import { member, posted } from "../../.server/platform";

import { executiveOfficeTitle } from "../../core/executive-office";

type Account = {
  name: string | null;
  mobile: string | null;
  office: string | null;
  revision: number;
  sessions: { started: string; current_session: boolean }[];
  events: { event: string; at: string }[];
  securityEvents: { event: string; at: string }[];
};
export async function loader({ request }: LoaderFunctionArgs) {
  const { client, user, headers } = await member(request);
  const [profile, level, photos] = await Promise.all([
    client.rpc("global_my_account"),
    client.auth.mfa.getAuthenticatorAssuranceLevel(),
    client.storage
      .from("global-private-avatars")
      .list(user.id, { search: "profile", limit: 1 }),
  ]);
  if (profile.error || level.error)
    throw data("Account settings unavailable", { status: 503, headers });
  return data(
    {
      account: profile.data as Account,
      invited: Boolean(user.invited_at),
      email: user.email ?? "",
      photoVersion:
        photos.data?.find((p) => p.name === "profile")?.updated_at ?? null,
      providers: (user.identities ?? []).map((i) => i.provider),
      mfa: level.data.currentLevel === "aal2",
    },
    { headers },
  );
}
const profileInput = z.object({
  name: z.string().trim().min(1).max(100),
  mobile: z.union([z.literal(""), z.string().regex(/^\+[1-9]\d{6,14}$/)]),
  revision: z
    .string()
    .regex(/^\d{1,9}$/)
    .transform(Number),
});
export async function action({ request }: ActionFunctionArgs) {
  const form = await posted(request);
  const { client, headers } = await member(request);
  const message = (text: string, status = 200) =>
    data({ message: text }, { headers, status });
  if (form.intent === "profile") {
    const fields = profileInput.safeParse(form);
    if (!fields.success)
      return message(
        "Enter a name and a mobile number with a country code, or leave the number blank.",
        400,
      );
    const { name, mobile, revision } = fields.data;
    const r = await client.rpc("global_save_my_profile", {
      display_name: name,
      mobile_number: mobile,
      expected: revision,
    });
    if (r.error?.code === "40001")
      return message(
        "Your profile changed. Review the latest details and save again.",
        409,
      );
    return r.error
      ? message("Unable to save profile.", 503)
      : message("Profile saved.");
  }
  if (form.intent === "signout") {
    const r = await client.auth.signOut({ scope: "local" });
    if (r.error) return message("Unable to sign out.", 503);
    return redirect("/login", { headers });
  }
  if (form.intent === "signout_others") {
    const level = await client.auth.mfa.getAuthenticatorAssuranceLevel();
    if (level.error || level.data.currentLevel !== "aal2")
      return message(
        "Verify your authenticator before managing other sessions.",
        403,
      );
    const r = await client.auth.signOut({ scope: "others" });
    return r.error
      ? message("Unable to sign out other sessions.", 503)
      : message(
          "Other sessions signed out. Previously issued access tokens expire on their normal schedule.",
        );
  }
  return message("Unknown account action.", 400);
}
export default function AccountSettings() {
  const operationalLabel = useLabel();
  const { account, email, providers, mfa, photoVersion, invited } =
    useLoaderData<typeof loader>();
  const result = useActionData<typeof action>();
  const events = [...account.securityEvents, ...account.events].sort((a, b) =>
    b.at.localeCompare(a.at),
  );
  const officeTitle = executiveOfficeTitle(account.office);
  const photo = useFetcher<{ message: string }>();
  return (
    <section className="wrap page narrow">
      <Link to="/workspace"><LocalText value={"← Workspace"} /></Link>
      <h1><LocalText value={"Profile & security"} /></h1>
      {invited && !account.office && <aside className="notice"><h2><LocalText value={"Invited account setup"} /></h2><p><LocalText value={"Your email is verified."} /> {mfa ? operationalLabel("If you were invited to an executive office, the platform operator can now check your identity and activate your assignment.") : operationalLabel("Verify your own authenticator before an executive assignment can be activated.")}</p><Link to="/auth/mfa"><LocalText value={"Authenticator settings"} /></Link> · <Link to="/workspace"><LocalText value={"My assigned workspaces"} /></Link> · <Link to="/track"><LocalText value={"My applications"} /></Link></aside>}
      {officeTitle && <p>{officeTitle} · <Link to="/executive"><LocalText value={"Executive workspace"} /></Link></p>}
      {result && <p role="status">{operationalLabel(result.message ?? "")}</p>}
      <h2><LocalText value={"Personal information"} /></h2>
      <Form method="post" key={account.revision}>
        <input type="hidden" name="revision" value={account.revision} />
        <label>
          <LocalText value={"Display name"} />
          <input
            name="name"
            autoComplete="name"
            defaultValue={account.name ?? ""}
            maxLength={100}
            required
          />
        </label>
        <label>
          <LocalText value={"Contact mobile with country code"} />
          <input
            name="mobile"
            type="tel"
            autoComplete="tel"
            placeholder="+880…"
            defaultValue={account.mobile ?? ""}
          />
        </label>
        <button name="intent" value="profile">
          <LocalText value={"Save profile"} />
        </button>
      </Form>
      <h2><LocalText value={"Profile photo"} /></h2>
      {photoVersion && (
        <img
          src={"/account/photo?v=" + encodeURIComponent(photoVersion)}
          alt={operationalLabel("Your profile")}
          width="100"
          height="100"
        />
      )}
      <photo.Form
        method="post"
        action="/account/photo"
        encType="multipart/form-data"
      >
        <label>
          <LocalText value={"Private photo (JPEG or PNG, up to 2 MiB)"} />
          <input
            type="file"
            name="photo"
            accept="image/jpeg,image/png"
            required
          />
        </label>
        <button><LocalText value={"Save photo"} /></button>
      </photo.Form>
      {photo.data && <p role="status"><LocalText value={photo.data.message ?? ""} /></p>}
      <h2><LocalText value={"Sign-in methods"} /></h2>
      <Link to="/account/security"><LocalText value={"Manage sign-in and recovery"} /></Link>
      <p><LocalText value={"Verified email ·"} /> {email}</p>
      {providers.length > 0 && <p><LocalText value={"Linked providers ·"} /> {providers.join(", ")}</p>}
      <Link to="/auth/mfa">
        {mfa ? operationalLabel("Manage authenticator") : operationalLabel("Verify or set up authenticator")}
      </Link>
      <h2><LocalText value={"Sessions"} /></h2>
      {account.sessions.length === 0 ? (
        <p><LocalText value={"No session details available."} /></p>
      ) : (
        <ul>
          {account.sessions.map((s, i) => (
            <li key={s.started + i}>
              {s.current_session ? operationalLabel("This session") : operationalLabel("Other session")} ·{" "}
              {new Date(s.started).toISOString().slice(0, 16).replace("T", " ")}{" "}
              UTC
            </li>
          ))}
        </ul>
      )}
      <Form method="post">
        <button name="intent" value="signout">
          <LocalText value={"Sign out here"} />
        </button>
        {mfa && (
          <button name="intent" value="signout_others">
            <LocalText value={"Sign out other sessions"} />
          </button>
        )}
      </Form>
      <h2><LocalText value={"Account activity"} /></h2>
      {events.length === 0 ? (
        <p><LocalText value={"No recorded account activity."} /></p>
      ) : (
        <ul>
          {events.map((e, i) => (
            <li key={e.at + i}>
              {e.event === "account.profile_saved"
                ? operationalLabel("Profile updated")
                : e.event}{" "}
              · {new Date(e.at).toISOString().slice(0, 16).replace("T", " ")}{" "}
              UTC
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
