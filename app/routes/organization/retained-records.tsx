import { data, Form, Link, useLoaderData, type LoaderFunctionArgs } from "react-router";
import { z } from "zod";
import { member } from "../../.server/platform";

type Rights = { contracts:boolean; journals:boolean; export:boolean };
type ArchiveRow = {id:string; label?:string; version?:string; amount:string; currency:string; state?:string; start_at?:string; end_at?:string;
  agreement_ref?:string; decision_ref?:string; reference?:string; book?:string; debit?:string; credit?:string; posted_at?:string; reconciled_at?:string; reversal?:boolean};
export async function loader({request,params}:LoaderFunctionArgs) {
  const {client,headers}=await member(request);
  const {data:rights,error}=await client.rpc("global_retained_access",{target:params.org});
  if(error) throw data("Record permissions unavailable",{headers,status:503});
  const access=rights as Rights;
  if(!access.contracts && !access.journals) throw data("Record access required",{headers,status:403});
  const query=new URL(request.url).searchParams;
  const kind=z.enum(["contracts","journals"]).safeParse(query.get("category")??(access.contracts?"contracts":"journals"));
  const raw=query.get("page")??"1",page=Number(raw);
  if(!kind.success || !/^[1-9]\d*$/.test(raw) || !Number.isSafeInteger(page) || page>85899345) throw data("Invalid record page",{headers,status:400});
  const result=await client.rpc("global_retained_records",{target:params.org,category:kind.data,first_row:(page-1)*25,item:null});
  if(result.error) throw data("Records unavailable",{headers,status:result.error.code==="42501"?403:503});
  const records=result.data as ArchiveRow[];
  return data({access,org:params.org,category:kind.data,page,hasNext:records.length>25,records:records.slice(0,25)},{headers});
}
export default function RetainedRecords(){
  const {access,org,category,page,hasNext,records}=useLoaderData<typeof loader>();
  return <section className="wrap page narrow"><Link to="/workspace">My workspaces</Link><h1>Retained records</h1>
    <nav className="workspaceLinks" aria-label="Record categories">{access.contracts && <Link to="?category=contracts">Subscription agreements</Link>}
      {access.journals && <Link to="?category=journals">Posted accounting journals</Link>}</nav>
    <h2>{category==="contracts"?"Subscription agreements":"Posted accounting journals"}</h2>
    {!records.length && <p>No records on this page.</p>}
    {records.map(r=><article className="card" key={r.id}><h3>{r.label ?? r.reference}</h3>
      {category==="contracts"? <><p>{r.version} · {r.state} · {r.start_at} to {r.end_at}</p>
        <p>Agreement · {r.agreement_ref}</p><p>Decision · {r.decision_ref}</p></>:<>
        <p>{r.book} · {r.posted_at}{r.reversal && " · Reversal"}</p><p>Debit · {r.debit} · Credit · {r.credit}</p>
        <p>{r.reconciled_at ? "Reconciled · " + r.reconciled_at : "Awaiting reconciliation"}</p></>}
      <p>{r.currency} {r.amount}</p>
      {access.export && <Form method="post" reloadDocument action={"/organization/"+org+"/records/export"}>
        <input type="hidden" name="category" value={category}/><input type="hidden" name="id" value={r.id}/><button>Download record (JSON)</button>
      </Form>}</article>)}
    <nav aria-label="Record pages">{page>1 && <Link to={"?category="+category+"&page="+(page-1)}>Previous page</Link>}
      {hasNext && <Link to={"?category="+category+"&page="+(page+1)}>Next page</Link>}</nav>
  </section>;
}
