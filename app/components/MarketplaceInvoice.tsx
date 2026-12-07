import { useLabel, WorkflowState } from "./Language";
import { Form } from "react-router";

export type Invoice = {
  order:string; title:string; scope:string; currency:string; total:string; agreement:string; invoice:string|null;
  supplier:string|null; bill:string|null; due:string|null; version:string|null; receipt:string|null; status:string;
  mayEnter:boolean; policies:{id:string;label:string;version:string;due:string}[];
};
export function MarketplaceInvoice({row,attempt}:{row:Invoice;attempt:string}) {
  const label = useLabel();
  return <section aria-label={label("Marketplace invoice")}><h4>{row.invoice ?? label("Marketplace invoice")}</h4>
    <p>{row.scope} · {row.currency} {row.total}</p><p>{label("Service agreement ·")} {row.agreement}</p>
    <p>{label("Invoice status ·")} <WorkflowState value={row.status} /></p>
    {row.supplier && <dl><dt>{label("Supplier")}</dt><dd>{row.supplier} · {row.bill}</dd>
      <dt>{label("Supplier payable")}</dt><dd>{row.currency} {row.due} · {row.version}</dd>
      {row.receipt && <><dt>{label("Remittance reference")}</dt><dd>{row.receipt}</dd></>}
    </dl>}
    {!row.invoice && row.policies.length>0 && <Form method="post">
      <input type="hidden" name="intent" value="invoice"/><input type="hidden" name="id" value={row.order}/>
      <label>{label("Customer invoice reference")}<input name="invoice" required minLength={4} maxLength={140}/></label>
      <label>{label("Contracted supplier")}<input name="supplier" required minLength={2} maxLength={140}/></label>
      <label>{label("Supplier invoice or statement reference")}<input name="bill" required minLength={4} maxLength={140}/></label>
      <label>{label("Agreed supplier charge")}<select name="policy" required defaultValue=""><option value="">{label("Select the matching policy")}</option>
        {row.policies.map(p=><option value={p.id} key={p.id}>{p.label} · {p.version} · {row.currency} {p.due}</option>)}</select></label>
      <button>{label("Issue invoice")}</button>
    </Form>}
    {!row.invoice && !row.policies.length && <p>{label("A current supplier charge policy in {currency} is required.").replace("{currency}",row.currency)}</p>}
    {row.mayEnter && <Form method="post"><input type="hidden" name="intent" value="marketplace_remit"/>
      <input type="hidden" name="id" value={row.order}/><input type="hidden" name="attempt" value={attempt}/>
      <label>{label("Actual supplier remittance reference")}<input name="proof" required minLength={4} maxLength={140}/></label>
      <button>{label("Record remittance for posting")}</button></Form>}
  </section>;
}
