import {
  Form,
  Link,
  data,
  useLoaderData,
  useActionData,
  type LoaderFunctionArgs,
  type ActionFunctionArgs,
} from "react-router";
import { z } from "zod";
import { member, posted } from "../../.server/platform";
type Desk = {
  organizations: { id: string; name: string }[];
  invites: {
    id: string;
    org: string;
    orgId: string;
    designation: string;
    capability: string;
    expires: string;
    recipient: boolean;
    revoke: boolean;
  }[];
};
export async function loader({ request }: LoaderFunctionArgs) {
  const { client, headers } = await member(request);
  const r = await client.rpc("global_staff_desk");
  if (r.error)
    throw data("Invitation service unavailable", { status: 503, headers });
  return data(r.data as Desk, { headers });
}
const command = z.discriminatedUnion("intent", [
  z.object({
    intent: z.literal("invite"),
    target: z.uuid(),
    address: z.email().max(254),
    job_title: z.string().trim().min(2).max(100),
    cap: z.enum(["membership.only", "crm.assigned"]),
  }),
  z.object({ intent: z.literal("accept"), id: z.uuid() }),
  z.object({ intent: z.literal("revoke"), id: z.uuid(), target: z.uuid() }),
]);
export async function action({ request }: ActionFunctionArgs) {
  const input = command.safeParse(await posted(request));
  const { client, headers } = await member(request);
  if (!input.success)
    return data(
      { message: "Check the email, designation and organization." },
      { headers, status: 400 },
    );
  const x = input.data;
  const r =
    x.intent === "accept"
      ? await client.rpc("global_staff_accept", { invitation: x.id })
      : x.intent === "revoke"
        ? await client.rpc("global_staff_revoke", {
            target: x.target,
            invitation: x.id,
          })
        : await client.rpc("global_staff_invite", {
            target: x.target,
            address: x.address,
            job_title: x.job_title,
            cap: x.cap,
          });
  return data(
    {
      message: r.error?.message === "Contract capacity reached"
        ? "The organization's active membership limit is full. The invitation can be accepted once a seat is available."
        : r.error
        ? "Invitation unavailable. Check scope, expiry and existing membership."
        : "Invitation updated.",
    },
    { headers, status: r.error ? 409 : 200 },
  );
}
export default function Invites() {
  const q = useLoaderData<typeof loader>(),
    r = useActionData<typeof action>();
  return (
    <section className="wrap page narrow">
      <Link to="/workspace">← My workspaces</Link>
      <h1>Staff invitations</h1>
      {r && <p role="status">{r.message}</p>}
      {q.organizations.length > 0 && (
        <Form method="post">
          <input type="hidden" name="intent" value="invite" />
          <label>
            Organization
            <select name="target">
              {q.organizations.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Verified account email
            <input name="address" type="email" required />
          </label>
          <label>
            Job designation
            <input name="job_title" minLength={2} maxLength={100} required />
          </label>
          <label>
            Access
            <select name="cap">
              <option value="membership.only">Organization membership</option>
              <option value="crm.assigned">Assigned CRM enquiries</option>
            </select>
          </label>
          <p>
            The invitation appears in the recipient's verified account and
            expires after seven days.
          </p>
          <button className="button">Issue invitation</button>
        </Form>
      )}
      {!q.invites.length && <p>No pending invitations.</p>}
      {q.invites.map((i) => (
        <article className="card" key={i.id}>
          <h2>{i.org}</h2>
          <p>
            {i.designation} · {i.capability} · Expires {i.expires}
          </p>
          <Form method="post">
            <input type="hidden" name="id" value={i.id} />
            <input type="hidden" name="target" value={i.orgId} />
            {i.recipient && (
              <button name="intent" value="accept">
                Accept invitation
              </button>
            )}
            {i.revoke && (
              <button name="intent" value="revoke">
                Revoke invitation
              </button>
            )}
          </Form>
        </article>
      ))}
    </section>
  );
}
