import { useLabel, LocalText, WorkflowState } from "../../components/Language";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { providerChannels, sendingEnabled, sendApprovedTemplate } from "../../.server/whatsapp";
import { data, Form, Link, useActionData, useLoaderData, type LoaderFunctionArgs, type ActionFunctionArgs } from "react-router";
import { member, posted } from "../../.server/platform";

type Conversation = {id:string;lead:string;reference:string;mine:boolean;contact:string;optedIn:boolean;staffControl:boolean;
  messages:{id:string;kind:string;body:string;sentAt:string}[]};

type Followups={version:number;phone:string;templates:{name:string;language:string}[];jobs:{id:string;name:string;language:string;due:string;state:string;dueNow:boolean}[]};
export async function loader({request,params}:LoaderFunctionArgs){
  const {client,headers}=await member(request);
  const result=await client.rpc("global_conversations",{target:params.org});
  if(result.error)throw data("Conversations unavailable.",{headers,status:result.error.code==="42501"?403:503});
  const followups=await client.rpc("global_followup_desk",{target:params.org});
  if(followups.error)throw data("Follow-up status unavailable.",{headers,status:503});
  return data({rows:result.data as Conversation[],org:params.org,followups:followups.data as Record<string,Followups>,attempt:randomUUID(),canSend:sendingEnabled()},{headers});
}
const id=z.uuid(),version=z.coerce.number().int().nonnegative().max(2147483646);
const command=z.discriminatedUnion("intent",[
  z.object({intent:z.literal("control"),item:id,version,operation:z.enum(["opt_in","opt_out","takeover","resume"]),proof:z.string().trim().min(4).max(180)}),
  z.object({intent:z.literal("schedule"),item:id,attempt:id,version,template:z.string().regex(/^[a-z0-9_]{1,128}:[A-Za-z_]{2,12}$/),due:z.iso.datetime({local:true}).regex(/^\d{4}-\d\d-\d\dT\d\d:\d\d$/)}),
  z.object({intent:z.literal("send"),item:id,phone:z.string().regex(/^\d{4,32}$/),confirm:z.literal("yes")}),
]);
export async function action({request,params}:ActionFunctionArgs){
  const {client,headers}=await member(request);
  const parsed=command.safeParse(await posted(request));
  if(!parsed.success)return data({message:"Check consent, template, evidence and time."},{headers,status:400});
  const x=parsed.data,target=params.org;
  if(x.intent==="send"){
    const ch=providerChannels().find(c=>c.phone===x.phone);
    if(!ch || !sendingEnabled())return data({message:"Live sending is disabled."},{headers,status:503});
    const attempt=randomUUID(),common={phone:ch.phone,account:ch.account,capability:ch.capability,attempt};
    const claimed=await client.rpc("global_followup_claim",{...common,target,item:x.item});
    if(claimed.error)return data({message:"Send unavailable. Check assignment, time, consent and staff takeover."},{headers,status:409});
    const outcome=await sendApprovedTemplate(ch.phone,claimed.data.contact,claimed.data.name,claimed.data.language);
    const saved=await client.rpc("global_followup_result",{...common,...outcome});
    return data({message:saved.error || outcome.outcome==="unknown"?"Delivery is uncertain. Check the provider receipt before further action.":outcome.outcome==="rejected"?"The provider rejected the message.":"Provider accepted the message. Delivery receipts will update the status."},{headers,status:saved.error?503:200});
  }
  const result=x.intent==="control"?await client.rpc("global_conversation_control",{target,item:x.item,expected:x.version,operation:x.operation,proof:x.proof})
    :await client.rpc("global_followup_schedule",{target,item:x.item,attempt:x.attempt,expected:x.version,template:x.template.split(":")[0],locale:x.template.split(":")[1],due:x.due+":00Z"});
  return data({message:result.error?"Follow-up update unavailable. Refresh consent and assignment.":"Follow-up record saved."},{headers,status:result.error?409:200});
}
export default function Conversations(){
  const operationalLabel = useLabel();
  const {rows,org,attempt,followups,canSend}=useLoaderData<typeof loader>(),result=useActionData<typeof action>();
  return <section className="wrap page narrow"><Link to={"/organization/"+org+"/crm"}><LocalText value={"Lead inbox"} /></Link>
    <h1><LocalText value={"WhatsApp conversations"} /></h1>{result && <p role="status">{operationalLabel(result.message ?? "")}</p>}{!rows.length && <p><LocalText value={"No conversations in scope."} /></p>}
    {rows.map(c=><article key={c.id} className="card"><h2>{c.contact} · {c.reference}</h2>
      {c.mine && <p><LocalText value={"Assigned to you"} /></p>}<p>{c.optedIn?operationalLabel("Follow-up consent recorded"):operationalLabel("No active follow-up consent")}</p>
      <ol>{c.messages.map(m=><li key={m.id}><time dateTime={m.sentAt}>{new Date(m.sentAt).toUTCString()}</time>
        <p>{m.kind==="text"?m.body:operationalLabel("Received ")+m.kind+operationalLabel(" message")}</p></li>)}</ol>
      {followups[c.id] && <FollowupControls conversation={c} info={followups[c.id]} attempt={attempt} canSend={canSend}/>}
    </article>)}</section>;
}


function FollowupControls({conversation:c,info,attempt,canSend}:{conversation:Conversation;info:Followups;attempt:string;canSend:boolean}){
  const operationalLabel = useLabel();
  return <section aria-label={operationalLabel("Follow-up")}><h3><LocalText value={"Follow-up"} /></h3><p>{c.staffControl?operationalLabel("Staff takeover active"):operationalLabel("Staff takeover inactive")}</p>
    {c.mine && <Form method="post"><input type="hidden" name="intent" value="control"/><input type="hidden" name="item" value={c.id}/>
      <input type="hidden" name="version" value={info.version}/>
      <label><LocalText value={"Customer consent or staff action evidence"} /><input name="proof" minLength={4} maxLength={180} required/></label>
      <button name="operation" value={c.optedIn?"opt_out":"opt_in"}>{c.optedIn?operationalLabel("Record opt-out"):operationalLabel("Record verified customer opt-in")}</button>
      <button name="operation" value={c.staffControl?"resume":"takeover"}>{c.staffControl?operationalLabel("Release staff takeover"):operationalLabel("Take over conversation")}</button>
    </Form>}
    {c.mine && c.optedIn && !c.staffControl && !!info.templates.length && <Form method="post"><input type="hidden" name="intent" value="schedule"/>
      <input type="hidden" name="item" value={c.id}/><input type="hidden" name="version" value={info.version}/>
      <input type="hidden" name="attempt" value={attempt}/><label><LocalText value={"Approved template"} /><select name="template" required>
        {info.templates.map(t=><option key={t.name+":"+t.language} value={t.name+":"+t.language}>{t.name} · {t.language}</option>)}</select></label>
      <label><LocalText value={"Follow-up time (UTC)"} /><input type="datetime-local" name="due" required/></label><button><LocalText value={"Schedule follow-up"} /></button></Form>}
    {info.jobs.map(j=><section key={j.id}><p>{j.name} · {j.language} · {new Date(j.due).toUTCString()} · <WorkflowState value={j.state} /></p>
      {j.dueNow && (canSend?<Form method="post"><input type="hidden" name="intent" value="send"/><input type="hidden" name="item" value={j.id}/>
        <input type="hidden" name="phone" value={info.phone}/><label><input type="checkbox" name="confirm" value="yes" required/><LocalText value={"Send this approved template to this contact."} /></label>
        <button><LocalText value={"Send due follow-up"} /></button></Form>:<p><LocalText value={"Live sending is disabled."} /></p>)}
    </section>)}
  </section>;
}
