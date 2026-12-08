import { useLabel, LocalText, WorkflowState } from "../../components/Language";
import { randomUUID } from "node:crypto";
import { data, Form, Link, useActionData, useLoaderData, type ActionFunctionArgs, type LoaderFunctionArgs } from "react-router";
import { z } from "zod";
import { member, posted } from "../../.server/platform";
import { approvedModel, proposeReservedAvailability } from "../../.server/model-assistant";
import { counts } from "../../core/executive-report";

type Job = { id: string; created_at: string; state: string; suggestion: "accept" | "pause" | "status" | "none" | null; confirmable: boolean; previous: boolean };
const brief = z.object({
  id: z.uuid(), from: z.iso.date(), until: z.iso.date(),
  counts: z.object({ leads: z.number().int().nonnegative(), successful: z.number().int().nonnegative(),
    resolved: z.number().int().nonnegative(), disputes: z.number().int().nonnegative() }),
});
const labels = { accept: "Accept new leads", pause: "Pause new assignments", status: "Check availability", none: "No supported action identified" };

export async function loader({ request, params }: LoaderFunctionArgs) {
  const {client,headers} = await member(request);
  const target = params.org;
  const [access, executive] = await Promise.all([
    client.rpc("global_assistant_access", { target }),
    client.rpc("global_executive_assistant_access", { target }),
  ]);
  const canModel = !access.error && access.data === true, canBrief = !executive.error && executive.data === true;
  if (!canModel && !canBrief) throw data("Assistant unavailable", { headers, status: access.error ? 503 : 403 });
  if (!canModel) return data({ canBrief, canModel, model: null, cloud: false, ready: false, jobs: [] as Job[], requestId: randomUUID(), target }, { headers });
  const enabled = await client.rpc("global_model_enabled", { target });
  if (enabled.error && enabled.error.code !== "PGRST202") throw data("Model settings unavailable", { headers, status:503 });
  const history = enabled.data === true ? await client.rpc("global_model_history", { target }) : null;
  if (history?.error) throw data("Assistant history unavailable", { headers,status:503 });
  const model=approvedModel(),cloud=Boolean(model?.startsWith("openai:"));
  const allowed=cloud && enabled.data===true ? await client.rpc("global_cloud_model_enabled",{target,policy_model:model}) : null;
  return data({ canBrief, canModel, model, cloud, ready:Boolean(model) && enabled.data === true && (!cloud || allowed?.data===true), jobs:(history?.data ?? []) as Job[], requestId:randomUUID(), target },{headers});
}
const command = z.discriminatedUnion("intent", [
  z.object({intent:z.literal("propose"), id:z.uuid(), displayedModel:z.string().max(100).optional(), task:z.string().trim().min(1).max(480)}),
  z.object({intent:z.literal("confirm"), id:z.uuid()}),
  z.object({intent:z.literal("executive_brief")}),
]);
export async function action({ request, params }: ActionFunctionArgs) {
  const {client,headers} = await member(request);
  const form = command.safeParse(await posted(request));
  const reply = (message:string,status=200) => data({message, brief: null as z.infer<typeof brief> | null},{headers,status});
  if (!form.success) return reply("Check your request.",400);
  const x = form.data, target = params.org;
  if (x.intent === "executive_brief") {
    const result = await client.rpc("global_executive_assistant_brief", { target });
    if (result.error) return reply("Executive report brief is unavailable.", result.error.code === "42501" ? 403 : 503);
    if (!result.data) return reply("No saved report for this organization.");
    const parsed = brief.safeParse(result.data);
    if (!parsed.success) return reply("Executive report brief is unavailable.", 503);
    return data({ message: "", brief: parsed.data }, { headers });
  }
  if (x.intent === "confirm") {
    const saved = await client.rpc("global_model_confirm",{target,item:x.id});
    if (saved.error) return reply("Confirmation unavailable. Refresh your suggestions.",saved.error.code==="42501" ? 403 : 409);
    const state = await client.rpc("global_assistant_status",{target});
    if (state.error || state.data !== saved.data) return reply("Refresh the inbox to check your availability.",409);
    return reply(state.data ? "You are accepting new leads." : "New assignments paused.");
  }
  const model=approvedModel();
  if (!model) return reply("An approved model must be configured before making a suggestion.",503);
  const cloud=model.startsWith("openai:");
  if (cloud && x.displayedModel!==model) return reply("Refresh to review the approved provider before sending.",409);
  const reservation=cloud ? await client.rpc("global_cloud_model_reserve",{target,request_id:x.id,policy_model:model}) :
    await client.rpc("global_model_reserve",{target,request_id:x.id});
  if (reservation.error) return reply(reservation.error.code === "54000" ? "Approved assistant allowance reached." : "Request unavailable.",
    reservation.error.code === "54000" ? 429 : reservation.error.code === "42501" ? 403 : 409);
  let choice;
  try { choice = await proposeReservedAvailability(reservation.data,x.task); }
  catch {
    await client.rpc("global_model_proposal",{target,item:x.id,choice:"failed"});
    return reply("The model could not return a supported suggestion.",503);
  }
  const recorded = await client.rpc("global_model_proposal",{target,item:x.id,choice});
  return recorded.error ? reply("Your suggestion could not be recorded.",409) : reply("Suggestion recorded.");
}
export default function ModelAssistant() {
  const operationalLabel = useLabel();
  const q=useLoaderData<typeof loader>(), result=useActionData<typeof action>();
  return <section className="wrap page narrow">
    <Link to={q.canModel ? "/organization/"+q.target+"/crm" : "/executive?org="+q.target}>
      <LocalText value={q.canModel ? "← Lead inbox" : "Executive workspace"} /></Link>
    <h1><LocalText value={q.canModel ? "CRM availability assistant" : "Executive reporting assistant"} /></h1>
    {result?.message && <p role="status">{operationalLabel(result.message)}</p>}
    {q.canBrief && <article className="card">
      {q.canModel && <h2><LocalText value="Executive reporting assistant" /></h2>}
      <Form method="post">
        <input type="hidden" name="intent" value="executive_brief"/>
        <button><LocalText value="Summarize latest saved report" /></button>
      </Form>
      {result?.brief && <section aria-live="polite">
        <p>{result.brief.from} — {result.brief.until} UTC</p>
        <dl className="reportGrid">{counts.map(([key, label]) =>
          <div key={key}><dt><LocalText value={label} /></dt><dd>{result.brief?.counts[key]}</dd></div>)}</dl>
        <Link to={"/executive/reports/"+q.target+"?report="+result.brief.id}><LocalText value="Open saved report" /></Link>
      </section>}
    </article>}
    {q.canModel && (q.ready ? <Form method="post">
      <input type="hidden" name="intent" value="propose"/><input type="hidden" name="id" value={q.requestId}/>
      <input type="hidden" name="displayedModel" value={q.model??""}/>
      {q.cloud && <p><LocalText value={"Your request and your current availability will be sent to OpenAI ("} />{q.model?.slice(7)}).</p>}
      <label><LocalText value={"Your request in Bangla or English"} /><textarea name="task" required maxLength={480} placeholder={operationalLabel("Pause new lead assignments")}/></label>
      <button className="button">{q.cloud?operationalLabel("Send to OpenAI for a suggestion"):operationalLabel("Preview suggestion")}</button>
    </Form> : <p><LocalText value={"The model assistant is awaiting approved provider and organization settings."} /></p>)}
    {q.jobs.length > 0 && <h2><LocalText value={"My recent requests"} /></h2>}
    {q.jobs.map(j=><article className="card" key={j.id}>
      <h3>{j.suggestion ? operationalLabel(labels[j.suggestion]) : j.state === "failed" ? operationalLabel("Model request failed") : operationalLabel("Request reserved")}</h3>
      <p><WorkflowState value={j.state} /> · <time dateTime={j.created_at}>{new Date(j.created_at).toUTCString()}</time></p>
      {j.suggestion === "status" && <p>{j.previous ? operationalLabel("Accepting new leads at the time of the request.") : operationalLabel("Assignments were paused at the time of the request.")}</p>}
      {j.confirmable && <Form method="post"><input type="hidden" name="intent" value="confirm"/><input type="hidden" name="id" value={j.id}/>
        <button className="button"><LocalText value={"Confirm ·"} /> {j.suggestion && operationalLabel(labels[j.suggestion])}</button></Form>}
    </article>)}
  </section>;
}
