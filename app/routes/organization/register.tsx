import { useLabel, LocalText, WorkflowState } from "../../components/Language";
import {
  Form,
  Link,
  data,
  useLoaderData,
  useActionData,
  type LoaderFunctionArgs,
  type ActionFunctionArgs,
} from "react-router";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { member, posted } from "../../.server/platform";
import { originalOrganization } from "../../config/original-organizations";
type Registry = {
  reviewer: boolean;
  rows: {
    id: string;
    legal: string;
    country: string;
    licence: string;
    status: string;
    mine: boolean;
  }[];
};
type Activation = {
  id:string; legal:string; active:boolean; state:string; proposal:string|null; agreement:string|null;
  expires:string|null; propose:boolean; decide:boolean;
};
export async function loader({ request }: LoaderFunctionArgs) {
  const { client, headers } = await member(request);
  const r = await client.rpc("global_org_registry");
  if (r.error) throw data("Registry unavailable", { status: 503, headers });
  const activation = await client.rpc("global_org_activation_desk");
  const original = originalOrganization(new URL(request.url).searchParams.get("original"));
  return data({ key: randomUUID(), registry: r.data as Registry,
    activations: (activation.data ?? []) as Activation[], activationUnavailable: Boolean(activation.error),
    original: original && {
      slug: original.slug, legalName: original.legalName, country: original.country, registration: original.registration,
    } }, { headers });
}
const command = z.discriminatedUnion("intent", [
  z.object({ intent:z.literal("activation"), registration:z.uuid(), proposal:z.uuid(), operation:z.enum(["propose","approved","declined"]), evidence:z.string().trim().min(4).max(180) }),
  z.object({
    intent: z.literal("submit"),
    attempt: z.uuid(),
    nation: z.string().regex(/^[a-z]{2}$/i),
    legal: z.string().trim().min(3).max(160),
    licence_ref: z.string().trim().min(3).max(80),
  }),
  z.object({
    intent: z.literal("decide"),
    application: z.uuid(),
    decision: z.enum(["verified", "declined"]),
    evidence_ref: z.string().trim().min(4).max(180),
  }),
]);
export async function action({ request }: ActionFunctionArgs) {
  const input = command.safeParse(await posted(request));
  const { client, headers } = await member(request);
  if (!input.success)
    return data(
      { message: "Check the legal name, country, licence and reference." },
      { headers, status: 400 },
    );
  const x = input.data;
  if (x.intent === "activation") {
    const result = await client.rpc("global_org_activation",{registration_id:x.registration,
      request_id:x.proposal,operation:x.operation,evidence:x.evidence});
    return data({message:result.error ? "Activation could not be recorded. Check the proposal, existing access and independent review."
      : x.operation === "approved" ? "Organization activated." : x.operation === "declined" ? "Activation declined." : "Activation submitted for independent approval."},
      {headers,status:result.error ? (result.error.code === "42501" ? 403 : 409) : 200});
  }
  const r =
    x.intent === "submit"
      ? await client.rpc("global_org_submit", {
          attempt: x.attempt,
          nation: x.nation,
          legal: x.legal,
          licence_ref: x.licence_ref,
        })
      : await client.rpc("global_org_decide", {
          application: x.application,
          decision: x.decision,
          evidence_ref: x.evidence_ref,
        });
  return data(
    {
      message: r.error
        ? "The registration could not be updated."
        : "Registration saved.",
    },
    { headers, status: r.error ? 409 : 200 },
  );
}
export default function Register() {
  const operationalLabel = useLabel();
  const { key, registry, activations, activationUnavailable, original } = useLoaderData<typeof loader>(),
    r = useActionData<typeof action>();
  return (
    <section className="wrap page narrow">
      <Link to="/directory"><LocalText value={"← Agency directory"} /></Link>
      <h1><LocalText value={"Organization registration"} /></h1>
      <Link to="/directory?view=licences"><LocalText value={"RL licence verification"} /> →</Link>
      <p>
        <LocalText value={"Submit the legal identity for independent review. Account assignment and operational activation require separate authorization."} />
      </p>
      {r && <p role="status">{operationalLabel(r.message ?? "")}</p>}
      {original && <p>
        <LocalText value={"Original reference. Confirm the current legal and registration details before submitting."} />
      </p>}
      <Form key={original?.slug ?? "general"} method="post">
        <input type="hidden" name="intent" value="submit" />
        <input type="hidden" name="attempt" value={key} />
        <label>
          <LocalText value={"Legal name"} />
          <input name="legal" defaultValue={original?.legalName} required minLength={3} maxLength={160} />
        </label>
        <label>
          <LocalText value={"Country code"} />
          <input
            name="nation"
            defaultValue={original?.country}
            minLength={2}
            maxLength={2}
            pattern="[A-Za-z]{2}"
            required
          />
        </label>
        <label>
          <LocalText value={"Licence reference"} />
          <input name="licence_ref" defaultValue={original?.registration} minLength={3} maxLength={80} required />
        </label>
        <button className="button"><LocalText value={"Submit for review"} /></button>
      </Form>
      <h2><LocalText value={"Registrations"} /></h2>
      {!registry.rows.length && <p><LocalText value={"No registrations available."} /></p>}
      {registry.rows.map((row) => (
        <article className="card" key={row.id}>
          <h3>{row.legal}</h3>
          <p>
            {row.country} · {row.licence} · <WorkflowState value={row.status} />
          </p>
          {registry.reviewer && !row.mine && row.status === "submitted" && (
            <Form method="post">
              <input type="hidden" name="intent" value="decide" />
              <input type="hidden" name="application" value={row.id} />
              <label>
                <LocalText value={"Verification reference"} />
                <input
                  name="evidence_ref"
                  minLength={4}
                  maxLength={180}
                  required
                />
              </label>
              <label>
                <LocalText value={"Decision"} />
                <select name="decision">
                  <option value="verified"><LocalText value={"Verify legal identity"} /></option>
                  <option value="declined"><LocalText value={"Decline registration"} /></option>
                </select>
              </label>
              <button><LocalText value={"Record decision"} /></button>
            </Form>
          )}
        </article>
      ))}
      {(registry.reviewer || activations.length > 0 || activationUnavailable) && <section aria-labelledby="activation-heading">
        <h2 id="activation-heading"><LocalText value={"Operational activation"} /></h2>
        {activationUnavailable ? <p role="status"><LocalText value={"Activation records are temporarily unavailable."} /></p>
          : !activations.length && <p><LocalText value={"No verified organizations awaiting activation."} /></p>}
        {activations.map(row=><article key={row.id} className="card">
          <h3>{row.legal}</h3><p><LocalText value={"Operational status ·"} /> <WorkflowState value={row.state} /></p>
          {row.agreement && <p><LocalText value={"Agreement reference ·"} /> {row.agreement}</p>}
          {row.state==="pending" && row.expires && <p><LocalText value={"Review by"} /> {new Date(row.expires).toUTCString()}</p>}
          {(row.propose || row.decide) && <Form method="post">
            <input type="hidden" name="intent" value="activation"/><input type="hidden" name="registration" value={row.id}/>
            <input type="hidden" name="proposal" value={row.propose ? key : row.proposal ?? ""}/>
            <label>{row.propose ? operationalLabel("Signed operational agreement reference") : operationalLabel("Independent decision reference")}
              <input name="evidence" minLength={4} maxLength={180} required/></label>
            {row.propose ? <button name="operation" value="propose"><LocalText value={"Propose activation"} /></button>
              : <><button name="operation" value="approved"><LocalText value={"Approve activation"} /></button> <button name="operation" value="declined"><LocalText value={"Decline activation"} /></button></>}
          </Form>}
        </article>)}
      </section>}
    </section>
  );
}
