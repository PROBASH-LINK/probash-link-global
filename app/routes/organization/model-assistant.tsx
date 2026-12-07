import { useLabel, LocalText, WorkflowState } from "../../components/Language";
import { randomUUID } from "node:crypto";
import { data, Form, Link, useActionData, useLoaderData, type ActionFunctionArgs, type LoaderFunctionArgs } from "react-router";
import { z } from "zod";
import { member, posted } from "../../.server/platform";
import { approvedModel, proposeReservedAvailability } from "../../.server/model-assistant";

type Job = { id: string; created_at: string; state: string; suggestion: "accept" | "pause" | "status" | "none" | null; confirmable: boolean; previous: boolean };
const labels = { accept: "Accept new leads", pause: "Pause new assignments", status: "Check availability", none: "No supported action identified" };

export async function loader({ request, params }: LoaderFunctionArgs) {
  const {client,headers} = await member(request);
  const target = params.org;
  const access = await client.rpc("global_assistant_access", { target });
  if (access.error || access.data !== true) throw data("Assistant unavailable", { headers, status: access.error ? 503 : 403 });
  const enabled = await client.rpc("global_model_enabled", { target });
  if (enabled.error && enabled.error.code !== "PGRST202") throw data("Model settings unavailable", { headers, status:503 });
  const history = enabled.data === true ? await client.rpc("global_model_history", { target }) : null;
  if (history?.error) throw data("Assistant history unavailable", { headers,status:503 });
  const model=approvedModel(),cloud=Boolean(model?.startsWith("openai:"));
  const allowed=cloud && enabled.data===true ? await client.rpc("global_cloud_model_enabled",{target,policy_model:model}) : null;
  return data({ model, cloud, ready:Boolean(model) && enabled.data === true && (!cloud || allowed?.data===true), jobs:(history?.data ?? []) as Job[], requestId:randomUUID(), target },{headers});
}
const command = z.discriminatedUnion("intent", [
  z.object({intent:z.literal("propose"), id:z.uuid(), displayedModel:z.string().max(100).optional(), task:z.string().trim().min(1).max(480)}),
  z.object({intent:z.literal("confirm"), id:z.uuid()}),
]);
export async function action({ request, params }: ActionFunctionArgs) {
  const {client,headers} = await member(request);
  const form = command.safeParse(await posted(request));
  const reply = (message:string,status=200) => data({message},{headers,status});
  if (!form.success) return reply("Check your request.",400);
  const x = form.data, target = params.org;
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
    <Link to={"/organization/"+q.target+"/crm"}><LocalText value={"← Lead inbox"} /></Link>
    <h1><LocalText value={"CRM availability assistant"} /></h1>
    {result && <p role="status">{operationalLabel(result.message ?? "")}</p>}
    {q.ready ? <Form method="post">
      <input type="hidden" name="intent" value="propose"/><input type="hidden" name="id" value={q.requestId}/>
      <input type="hidden" name="displayedModel" value={q.model??""}/>
      {q.cloud && <p><LocalText value={"Your request and your current availability will be sent to OpenAI ("} />{q.model?.slice(7)}).</p>}
      <label><LocalText value={"Your request in Bangla or English"} /><textarea name="task" required maxLength={480} placeholder={operationalLabel("Pause new lead assignments")}/></label>
      <button className="button">{q.cloud?operationalLabel("Send to OpenAI for a suggestion"):operationalLabel("Preview suggestion")}</button>
    </Form> : <p><LocalText value={"The model assistant is awaiting approved provider and organization settings."} /></p>}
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
