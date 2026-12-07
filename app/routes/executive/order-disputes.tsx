import { useLabel, LocalText } from "../../components/Language";
import { data, Link, useActionData, useLoaderData, type LoaderFunctionArgs, type ActionFunctionArgs } from "react-router";
import { z } from "zod";
import { member, posted } from "../../.server/platform";
import { OrderDispute, type Dispute } from "../../components/OrderDispute";

export async function loader({request}:LoaderFunctionArgs) {
  const {client,headers}=await member(request);
  const result=await client.rpc("global_order_disputes",{target:null,review_desk:true});
  if (result.error) throw data("Dispute review unavailable.",{headers,status:result.error.code==="42501"?403:503});
  return data({rows:result.data as Dispute[]},{headers});
}
const decision=z.object({id:z.uuid(),operation:z.enum(["resume","redeliver"]),proof:z.string().trim().min(10).max(400)});
export async function action({request}:ActionFunctionArgs) {
  const {client,headers}=await member(request);
  const input=decision.safeParse(await posted(request));
  if (!input.success) return data({message:"Enter a reason and supporting evidence."},{headers,status:400});
  const {id,operation,proof}=input.data;
  const result=await client.rpc("global_order_dispute_decide",{item:id,operation,proof});
  return data({message:result.error?"Decision unavailable. Check the dispute and independent review authority.":"Decision recorded."},
    {headers,status:result.error?(result.error.code==="42501"?403:409):200});
}
export default function OrderDisputes() {
  const operationalLabel = useLabel();
  const {rows}=useLoaderData<typeof loader>(),result=useActionData<typeof action>();
  return <section className="wrap page narrow"><Link to="/executive"><LocalText value={"Executive workspace"} /></Link><h1><LocalText value={"Order dispute review"} /></h1>
    {result && <p role="status">{operationalLabel(result.message ?? "")}</p>}{!rows.length && <p><LocalText value={"No order disputes submitted for review."} /></p>}
    {rows.map(d=><article className="card" key={d.id}><h3>{d.subject}</h3><OrderDispute record={d}/></article>)}
  </section>;
}
