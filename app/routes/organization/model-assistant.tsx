import { randomUUID } from "node:crypto";
import { data, Form, Link, useActionData, useLoaderData, type ActionFunctionArgs, type LoaderFunctionArgs } from "react-router";
import { z } from "zod";
import { member, posted } from "../../.server/platform";
import { approvedModel, proposeAvailability } from "../../.server/model-assistant";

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
  return data({ ready:Boolean(approvedModel()) && enabled.data === true, jobs:(history?.data ?? []) as Job[], requestId:randomUUID(), target },{headers});
}
const command = z.discriminatedUnion("intent", [
  z.object({intent:z.literal("propose"), id:z.uuid(), task:z.string().trim().min(1).max(480)}),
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
  if (!approvedModel()) return reply("A local model must be configured before making a suggestion.",503);
  const reservation = await client.rpc("global_model_reserve",{target,request_id:x.id});
  if (reservation.error) return reply(reservation.error.code === "54000" ? "Daily assistant allowance reached." : "Request unavailable.",
    reservation.error.code === "54000" ? 429 : reservation.error.code === "42501" ? 403 : 409);
  let choice;
  try { choice = await proposeAvailability(reservation.data.model,x.task,reservation.data.previous); }
  catch {
    await client.rpc("global_model_proposal",{target,item:x.id,choice:"failed"});
    return reply("The local model could not return a supported suggestion.",503);
  }
  const recorded = await client.rpc("global_model_proposal",{target,item:x.id,choice});
  return recorded.error ? reply("Your suggestion could not be recorded.",409) : reply("Suggestion recorded.");
}
export default function ModelAssistant() {
  const q=useLoaderData<typeof loader>(), result=useActionData<typeof action>();
  return <section className="wrap page narrow">
    <Link to={"/organization/"+q.target+"/crm"}>← Lead inbox</Link>
    <h1>CRM availability assistant</h1>
    {result && <p role="status">{result.message}</p>}
    {q.ready ? <Form method="post">
      <input type="hidden" name="intent" value="propose"/><input type="hidden" name="id" value={q.requestId}/>
      <label>Your request in Bangla or English<textarea name="task" required maxLength={480} placeholder="Pause new lead assignments"/></label>
      <button className="button">Preview suggestion</button>
    </Form> : <p>The model assistant is awaiting local and organization configuration.</p>}
    {q.jobs.length > 0 && <h2>My recent requests</h2>}
    {q.jobs.map(j=><article className="card" key={j.id}>
      <h3>{j.suggestion ? labels[j.suggestion] : j.state === "failed" ? "Model request failed" : "Request reserved"}</h3>
      <p>{j.state} · <time dateTime={j.created_at}>{new Date(j.created_at).toUTCString()}</time></p>
      {j.suggestion === "status" && <p>{j.previous ? "Accepting new leads at the time of the request." : "Assignments were paused at the time of the request."}</p>}
      {j.confirmable && <Form method="post"><input type="hidden" name="intent" value="confirm"/><input type="hidden" name="id" value={j.id}/>
        <button className="button">Confirm · {j.suggestion && labels[j.suggestion]}</button></Form>}
    </article>)}
  </section>;
}
