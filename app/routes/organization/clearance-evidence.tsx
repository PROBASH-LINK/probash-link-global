import { data, Link, useLoaderData, type LoaderFunctionArgs } from "react-router";
import { z } from "zod";
import { member } from "../../.server/platform";

type CaseStage = {position:number; label:string; verified:boolean; evidence:string | null};
type CaseRow = {id:string; stages:CaseStage[]};
type Outcome = {item:string; step:number; result:string | null};
export function verifiedClearance(cases: CaseRow[], outcomes: Outcome[], item:string, position:number) {
  const stage = cases.find(c=>c.id===item)?.stages.find(s=>s.position===position);
  if (!stage?.verified || !stage.evidence || !outcomes.some(o=>o.item===item && o.step===position && o.result==="cleared")) return null;
  return { label:stage.label, reference:stage.evidence };
}
export async function loader({request,params}:LoaderFunctionArgs) {
  const {client,headers} = await member(request);
  headers.set("Cache-Control","private, no-store");
  const target=params.org, item=params.item, position=Number(params.step);
  if (!z.uuid().safeParse(target).success || !item || !z.uuid().safeParse(item).success || !Number.isSafeInteger(position) || position<1)
    throw data("Evidence unavailable",{headers,status:404});
  const [desk,clearance] = await Promise.all([client.rpc("global_case_desk",{target}),client.rpc("global_clearance_desk",{target})]);
  if (desk.error || clearance.error) throw data("Evidence unavailable",{headers,status:[desk.error?.code,clearance.error?.code].includes("42501") ? 404 : 503});
  const evidence=verifiedClearance(desk.data.cases,clearance.data,item,position);
  if (!evidence) throw data("Evidence unavailable",{headers,status:404});
  return data({evidence,item,position,target},{headers});
}
export default function ClearanceEvidence() {
  const q=useLoaderData<typeof loader>();
  return <article className="wrap page narrow" id="clearance-evidence">
    <style>{`@media print { body * { visibility:hidden } #clearance-evidence, #clearance-evidence * { visibility:visible; color:black; background:white; } #clearance-evidence { position:absolute; inset:0 auto auto 0; width:100%; padding:1cm; } #clearance-evidence .screen-only { display:none } }`}</style>
    <Link className="screen-only" to={"/organization/"+q.target+"/cases"}>← Employment cases</Link>
    <p>PROBASH LINK GLOBAL</p><h1>Clearance verification record</h1>
    <dl><dt>Case reference</dt><dd>{q.item}</dd><dt>Verified stage</dt><dd>{q.position} · {q.evidence.label}</dd>
      <dt>Recorded official outcome</dt><dd>Cleared</dd><dt>Verified evidence reference</dt><dd>{q.evidence.reference}</dd></dl>
    <p>This internal record refers to the official evidence reviewed for this case.</p>
    <button type="button" className="button screen-only" onClick={()=>window.print()}>Print verification record</button>
  </article>;
}
