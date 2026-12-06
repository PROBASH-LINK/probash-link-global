import { Form } from "react-router";

export type Invoice = {
  order:string; title:string; scope:string; currency:string; total:string; agreement:string; invoice:string|null;
  supplier:string|null; bill:string|null; due:string|null; version:string|null; receipt:string|null; status:string;
  mayEnter:boolean; policies:{id:string;label:string;version:string;due:string}[];
};
export function MarketplaceInvoice({row,attempt}:{row:Invoice;attempt:string}) {
  return <section aria-label="Marketplace invoice"><h4>{row.invoice ?? "Marketplace invoice"}</h4>
    <p>{row.scope} · {row.currency} {row.total}</p><p>Service agreement · {row.agreement}</p>
    <p>Invoice status · {row.status}</p>
    {row.supplier && <dl><dt>Supplier</dt><dd>{row.supplier} · {row.bill}</dd>
      <dt>Supplier payable</dt><dd>{row.currency} {row.due} · {row.version}</dd>
      {row.receipt && <><dt>Remittance reference</dt><dd>{row.receipt}</dd></>}
    </dl>}
    {!row.invoice && row.policies.length>0 && <Form method="post">
      <input type="hidden" name="intent" value="invoice"/><input type="hidden" name="id" value={row.order}/>
      <label>Customer invoice reference<input name="invoice" required minLength={4} maxLength={140}/></label>
      <label>Contracted supplier<input name="supplier" required minLength={2} maxLength={140}/></label>
      <label>Supplier invoice or statement reference<input name="bill" required minLength={4} maxLength={140}/></label>
      <label>Agreed supplier charge<select name="policy" required defaultValue=""><option value="">Select the matching policy</option>
        {row.policies.map(p=><option value={p.id} key={p.id}>{p.label} · {p.version} · {row.currency} {p.due}</option>)}</select></label>
      <button>Issue invoice</button>
    </Form>}
    {!row.invoice && !row.policies.length && <p>A current supplier charge policy in {row.currency} is required.</p>}
    {row.mayEnter && <Form method="post"><input type="hidden" name="intent" value="marketplace_remit"/>
      <input type="hidden" name="id" value={row.order}/><input type="hidden" name="attempt" value={attempt}/>
      <label>Actual supplier remittance reference<input name="proof" required minLength={4} maxLength={140}/></label>
      <button>Record remittance for posting</button></Form>}
  </section>;
}
