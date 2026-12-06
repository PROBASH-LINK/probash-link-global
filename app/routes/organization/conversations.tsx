import { data, Link, useLoaderData, type LoaderFunctionArgs } from "react-router";
import { member } from "../../.server/platform";

type Conversation = {id:string;lead:string;reference:string;mine:boolean;contact:string;optedIn:boolean;staffControl:boolean;
  messages:{id:string;kind:string;body:string;sentAt:string}[]};

export async function loader({request,params}:LoaderFunctionArgs){
  const {client,headers}=await member(request);
  const result=await client.rpc("global_conversations",{target:params.org});
  if(result.error)throw data("Conversations unavailable.",{headers,status:result.error.code==="42501"?403:503});
  return data({rows:result.data as Conversation[],org:params.org},{headers});
}
export default function Conversations(){
  const {rows,org}=useLoaderData<typeof loader>();
  return <section className="wrap page narrow"><Link to={"/organization/"+org+"/crm"}>Lead inbox</Link>
    <h1>WhatsApp conversations</h1>{!rows.length && <p>No conversations in scope.</p>}
    {rows.map(c=><article key={c.id} className="card"><h2>{c.contact} · {c.reference}</h2>
      {c.mine && <p>Assigned to you</p>}<p>{c.optedIn?"Follow-up consent recorded":"No active follow-up consent"}</p>
      <ol>{c.messages.map(m=><li key={m.id}><time dateTime={m.sentAt}>{new Date(m.sentAt).toUTCString()}</time>
        <p>{m.kind==="text"?m.body:"Received "+m.kind+" message"}</p></li>)}</ol>
    </article>)}</section>;
}
