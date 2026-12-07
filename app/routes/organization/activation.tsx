import { useLabel, LocalText } from "../../components/Language";
import { data, Form, Link, useActionData, useLoaderData, type ActionFunctionArgs, type LoaderFunctionArgs } from "react-router";
import { z } from "zod";
import { member, posted } from "../../.server/platform";

const actions = ["interview","preliminary","submit","enter","accounts","confirm","activate"] as const;
type Step = typeof actions[number];
type File = { id: string; title: string; status: string; amount: string; currency: string; version: string; agency: string;
  action: Step | null; reference: string | null; officers: { id: string; name: string }[] | null };
const statusLabels: Record<string,string> = {
  new: "Interview pending", interviewed: "Interview recorded", preliminary: "Preliminary application verified",
  submitted: "Medical fee reference submitted", entered: "Awaiting Accounts verification",
  accounts_verified: "Awaiting final payment confirmation by Admin", admin_confirmed: "Awaiting executive approval", approved: "Recruitment file active",
};
const buttons: Record<Step,string> = {
  interview: "Record interview", preliminary: "Verify preliminary application", submit: "Submit medical fee reference",
  enter: "Create medical receipt entry", accounts: "Verify receipt as Accounts", confirm: "Confirm final payment as Admin",
  activate: "Approve and activate recruitment file",
};
export async function loader({ request }: LoaderFunctionArgs) {
  const {client, headers} = await member(request);
  const org = new URL(request.url).searchParams.get("org");
  if (org !== null && !z.uuid().safeParse(org).success) throw data("Unknown organization", { status: 404, headers });
  const result = await client.rpc("global_activation_desk", { target: org });
  if (result.error) throw data("Recruitment activation unavailable", { status: 503, headers });
  return data({ files: result.data as File[], org }, { headers });
}
const input = z.object({ item: z.uuid(), step: z.enum(actions), evidence: z.string().trim().min(4).max(140).optional(),
  documents: z.string().trim().min(4).max(140).optional(), officer: z.uuid().optional(), deadline: z.iso.date().optional() });
export async function action({ request }: ActionFunctionArgs) {
  const {client, headers} = await member(request);
  const form = input.safeParse(await posted(request));
  if (!form.success) return data({ message: "Check the required references and assignments." }, { status: 400, headers });
  const x = form.data;
  const r = await client.rpc("global_activation_step", { item:x.item, action_name:x.step, evidence:x.evidence ?? null,
    document_ref:x.documents ?? null, officer:x.officer ?? null, deadline:x.deadline ? x.deadline + "T00:00:00Z" : null });
  return data({ message:r.error ? "The step could not be saved. Check the evidence, independent approvals and current contract." :
    x.step === "activate" ? "Recruitment file activated." : "Step recorded." }, { headers, status:r.error ? (r.error.code === "42501" ? 403 : 409) : 200 });
}
export default function Activation() {
  const operationalLabel = useLabel();
  const {files,org} = useLoaderData<typeof loader>(), result=useActionData<typeof action>();
  return <section className="wrap page narrow">
    <Link to={org ? "/organization/"+org : "/workspace"}><LocalText value={"← Workspace"} /></Link>
    <h1><LocalText value={"Saudi recruitment activation"} /></h1>
    {result && <p role="status">{operationalLabel(result.message ?? "")}</p>}
    {!files.length && <p><LocalText value={"No managed recruitment files are available to you."} /></p>}
    {files.map(f=><article key={f.id} className="card">
      <h2>{f.title}</h2><p>{operationalLabel(statusLabels[f.status])}</p>
      <p><LocalText value={"Application"} /> {f.id}</p><p><LocalText value={"Recruiting agency ·"} /> {f.agency}</p>
      <p><LocalText value={"Medical fee ·"} /> {f.currency} {f.amount} <LocalText value={"· Policy"} /> {f.version}</p>
      {f.reference && <p><LocalText value={"Submitted receipt reference ·"} /> {f.reference}</p>}
      {f.action && <Form method="post">
        <input type="hidden" name="item" value={f.id}/><input type="hidden" name="step" value={f.action}/>
        {["interview","preliminary","submit"].includes(f.action) && <label>
          {f.action==="interview" ? operationalLabel("Interview record reference") : f.action==="preliminary" ? operationalLabel("Verified client information reference") : operationalLabel("Medical fee submission reference")}
          <input name="evidence" minLength={4} maxLength={140} required/></label>}
        {f.action==="preliminary" && <label><LocalText value={"Applicable document verification reference"} /><input name="documents" minLength={4} maxLength={140} required/></label>}
        {f.action==="activate" && <>
          <label><LocalText value={"Responsible officer"} /><select name="officer" required defaultValue=""><option value="" disabled><LocalText value={"Select an officer"} /></option>
            {f.officers?.map(o=><option key={o.id} value={o.id}>{o.name} · {o.id}</option>)}</select></label>
          <label><LocalText value={"Initial deadline (UTC)"} /><input type="date" name="deadline" required/></label>
        </>}
        <button className="button">{operationalLabel(buttons[f.action])}</button>
      </Form>}
    </article>)}
  </section>;
}
