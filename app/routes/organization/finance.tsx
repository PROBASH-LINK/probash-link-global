import { useLabel, LocalText, WorkflowState } from "../../components/Language";
import { MarketplaceInvoice, type Invoice } from "../../components/MarketplaceInvoice";
import FinanceJournals, { type JournalDesk } from "../../components/FinanceJournals";
import { financeBookSummary } from "../../core/finance-summary";
import { employmentLinks } from "../../.server/employment-links";
import {
  Form,
  Link,
  data,
  useLoaderData,
  useActionData,
  isRouteErrorResponse,
  useRouteError,
  type LoaderFunctionArgs,
  type ActionFunctionArgs,
} from "react-router";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { member, posted } from "../../.server/platform";
type PilgrimPayment = {
  id: string; title: string; amount: string; currency: string; status: string;
  settled: boolean; open: boolean; policies: {id:string;label:string;version:string}[];
};
type PayrollItem = {id:string;starts:string;ends:string;reference:string;gross:string;currency:string;policies:{id:string;label:string;version:string}[];
  entries:{id:string;reference:string;status:string}[]};
type StageFee = { item: string; step: number; label: string; version: string; currency: string; amount: string; settled: boolean; pending: boolean };
type Desk = {
  entry: boolean;
  approve: boolean;
  reconcile: boolean;
  policies: {
    id: string;
    label: string;
    version: string;
    currency: string;
    amount: string;
  }[];
  entries: {
    id: string;
    reference: string;
    version: string;
    book: string;
    currency: string;
    amount: string;
    posted: boolean;
    reconciled: boolean;
    historical?: boolean;
    canPost: boolean;
    canReconcile: boolean;
    canReverse: boolean;
  }[];
};
export async function loader({ request, params }: LoaderFunctionArgs) {
  const { client, headers } = await member(request);
  const q = await client.rpc("global_finance_desk", { target: params.org });
  if (q.error)
    throw data("Finance unavailable", {
      status: q.error.code === "42501" ? 403 : 503,
      headers,
    });
  const desk = q.data as Desk;
  const receipts=desk.entry ? await client.rpc("global_pilgrim_payment_desk",{target:params.org}) : null;
  if(receipts?.error && receipts.error.code!=="PGRST202")throw data("Pilgrimage receipts unavailable.",{headers,status:503});
  const payroll=desk.entry ? await client.rpc("global_payroll_posting_desk",{target:params.org}) : null;
  if(payroll?.error && payroll.error.code!=="42501")throw data("Payroll journal unavailable.",{headers,status:503});
  const cancellations=desk.reconcile ? await client.rpc("global_cancellation_finance_queue",{target:params.org}) : null;
  if(cancellations?.error)throw data("Cancellation finance queue unavailable.",{headers,status:503});
  const bills=await client.rpc("global_order_invoice_desk",{target:params.org,finance:true});
  if(bills.error) throw data("Supplier settlement unavailable.",{headers,status:503});
  const tickets = await client.rpc("global_ticket_finance_queue", { target: params.org });
  if (tickets.error && tickets.error.code !== "PGRST202") throw data("Ticket reconciliation unavailable", { headers, status: 503 });
  const journal = await client.rpc("global_journal_desk",{target:params.org});
  const charges = desk.entry ? await client.rpc("global_case_fee_desk", { target: params.org }) : null;
  if (charges?.error && charges.error.code !== "PGRST202") throw data("Stage fees unavailable", { headers, status: 503 });
  const fees = ((charges?.data ?? []) as StageFee[]).map(fee => ({ ...fee, key: randomUUID() }));
  const settlements = desk.reconcile ? (await employmentLinks(client, params.org ?? null, headers)).filter(row => row.settlement) : [];
  return data({ desk, org:params.org, receipts:(receipts?.data ?? []) as PilgrimPayment[], payroll:(payroll?.data ?? []) as PayrollItem[], cancellations:(cancellations?.data ?? []) as string[], bills:bills.data as Invoice[], ticketOrders: (tickets.data ?? []) as string[], journal: journal.error ? null : journal.data as JournalDesk, summary: financeBookSummary(desk.entries.filter(entry => !entry.historical)), fees, settlements, key: randomUUID() }, { headers });
}
const create = z.object({
  intent: z.enum(["enter", "reverse"]),
  id: z.uuid(),
  key: z.uuid(),
  reference: z.string().trim().min(4).max(140),
});
const confirm = z.object({
  intent: z.enum(["post", "reconcile"]),
  id: z.uuid(),
});
export async function action({ request, params }: ActionFunctionArgs) {
  const form = await posted(request);
  const { client, headers } = await member(request);
  if(form.intent==="pilgrim_receipt"){
    const receipt=z.object({booking:z.uuid(),policy:z.uuid(),attempt:z.uuid(),proof:z.string().trim().min(4).max(140)}).safeParse(form);
    if(!receipt.success)return data({message:"Check the booking, policy and bank receipt reference."},{headers,status:400});
    const x=receipt.data;
    const result=await client.rpc("global_pilgrim_payment_enter",{target:params.org,item:x.booking,policy:x.policy,attempt:x.attempt,proof:x.proof});
    return data({message:result.error?"Unable to record the receipt. Check MFA, payment policy and existing receipts.":"Booking receipt entered for independent posting and reconciliation."},{headers,status:result.error?(result.error.code==="42501"?403:409):200});
  }
  if(form.intent==="payroll_enter"){
    const entry=z.object({item:z.uuid(),policy:z.uuid(),attempt:z.uuid(),reference:z.string().trim().min(4).max(140)}).safeParse(form);
    if(!entry.success)return data({message:"Check the statement and journal reference."},{headers,status:400});
    const x=entry.data;
    const result=await client.rpc("global_payroll_posting_enter",{target:params.org,item:x.item,policy:x.policy,attempt_id:x.attempt,evidence:x.reference});
    return data({message:result.error?"Unable to enter payroll. Check MFA, policy, mapping and existing entries.":"Payroll entered for independent posting and reconciliation."},
      {headers,status:result.error?(result.error.code==="42501"?403:409):200});
  }
  if(form.intent==="marketplace_remit"){
    const x=z.object({id:z.uuid(),attempt:z.uuid(),proof:z.string().trim().min(4).max(140)}).safeParse(form);
    if(!x.success) return data({message:"Check the remittance reference."},{headers,status:400});
    const result=await client.rpc("global_order_remit",{target:params.org,item:x.data.id,attempt:x.data.attempt,proof:x.data.proof});
    return data({message:result.error?"Remittance unavailable. Check the invoice, receipt and finance authority.":"Remittance entered for independent posting."},
      {headers,status:result.error?409:200});
  }
  if (form.intent === "mapping_propose" || form.intent === "mapping_decide") {
    const code=z.string().trim().regex(/^[A-Z0-9][A-Z0-9._-]{0,39}$/);
    const mapping=z.discriminatedUnion("intent",[
      z.object({intent:z.literal("mapping_propose"),id:z.uuid(),attempt:z.uuid(),debit:code,credit:code,proof:z.string().trim().min(4).max(140)}),
      z.object({intent:z.literal("mapping_decide"),id:z.uuid(),choice:z.enum(["approved","declined"]),proof:z.string().trim().min(4).max(140)}),
    ]).safeParse(form);
    if(!mapping.success) return data({message:"Check the account codes and policy reference."},{headers,status:400});
    const m=mapping.data;
    const result=m.intent==="mapping_propose"
      ? await client.rpc("global_journal_mapping_propose",{target:params.org,policy:m.id,attempt:m.attempt,debit_code:m.debit,credit_code:m.credit,proof:m.proof})
      : await client.rpc("global_journal_mapping_decide",{target:params.org,item:m.id,choice:m.choice,proof:m.proof});
    return data({message:result.error?"Mapping unavailable. Check the policy and independent approval.":"Mapping recorded."},{headers,status:result.error?409:200});
  }
  if (form.intent === "case_fee") {
    const fee = z.object({ item: z.uuid(), step: z.coerce.number().int().positive(), key: z.uuid(),
      reference: z.string().trim().min(4).max(140) }).safeParse(form);
    if (!fee.success) return data({ message: "Check the stage and receipt reference." }, { headers, status: 400 });
    const r = await client.rpc("global_case_fee_enter", { target: params.org, item: fee.data.item, step: fee.data.step,
      receipt: fee.data.reference, attempt: fee.data.key });
    return data({ message: r.error ? "Stage receipt unavailable." : "Stage receipt recorded for independent review." },
      { headers, status: r.error ? 409 : 200 });
  }
  const c = create.safeParse(form),
    d = confirm.safeParse(form);
  const target = params.org;
  const result = c.success
    ? await client.rpc("global_finance_enter", {
        target,
        policy: c.data.intent === "enter" ? c.data.id : null,
        reversal: c.data.intent === "reverse" ? c.data.id : null,
        attempt: c.data.key,
        receipt_ref: c.data.reference,
      })
    : d.success
      ? await client.rpc("global_finance_confirm_invoice", {
          target,
          item: d.data.id,
          operation: d.data.intent,
        })
      : null;
  return data(
    {
      message:
        !result || result.error
          ? "Unable to record this financial action."
          : "Ledger updated.",
    },
    { headers, status: !result ? 400 : result.error ? 409 : 200 },
  );
}
export function ErrorBoundary() {
  const error = useRouteError();
  if (!isRouteErrorResponse(error) || error.status !== 403) throw error;

  return (
    <section className="wrap page narrow">
      <h1><LocalText value="Finance access required" /></h1>
      <p><LocalText value="Finance access requires an active entitlement and an authorized finance permission for the selected organization." /></p>
      <Link to="/workspace"><LocalText value="My workspaces" /></Link>
    </section>
  );
}

export default function Finance() {
  const operationalLabel = useLabel();
  const { desk: q, org, receipts = [], payroll = [], cancellations = [], bills = [], ticketOrders = [], journal, summary, fees, settlements, key } = useLoaderData<typeof loader>(),
    result = useActionData<typeof action>();
  return (
    <section className="wrap page narrow">
      <Link to="/workspace"><LocalText value={"← My workspaces"} /></Link>
      <h1><LocalText value={"Finance ledger"} /></h1>
      {q.entry && <Link to={"/organization/"+org+"/commissions"}><LocalText value={"Partner commissions"} /></Link>}
      {q.reconcile && <Link to="../appeals" relative="path"><LocalText value={"Review appeal payments"} /></Link>}
      {receipts.length>0 && <section><h2><LocalText value={"Pilgrimage booking payments"} /></h2>{receipts.map(r=><article className="card" key={r.id}>
        <h3>{r.title}</h3><p><LocalText value={"Booking"} /> {r.id} · {r.currency} {r.amount}</p>
        <p>{r.settled?operationalLabel("Payment reconciled"):r.status==="completed"?operationalLabel("Closed booking · payment requires reconciliation"):operationalLabel("Payment awaiting reconciliation")}</p>
        {r.open && (r.policies.length ? <Form method="post"><input type="hidden" name="intent" value="pilgrim_receipt"/>
          <input type="hidden" name="booking" value={r.id}/><input type="hidden" name="attempt" value={key}/>
          <label><LocalText value={"Approved booking policy"} /><select name="policy" required>{r.policies.map(p=><option key={p.id} value={p.id}>{p.label} · {p.version}</option>)}</select></label>
          <label><LocalText value={"Bank receipt reference"} /><input name="proof" minLength={4} maxLength={140} required/></label><button><LocalText value={"Record booking payment"} /></button></Form>:
          <p><LocalText value={"A matching approved receipt policy and account mapping are required."} /></p>)}</article>)}</section>}
      {payroll.length>0 && <section><h2><LocalText value={"Approved gross payroll"} /></h2>{payroll.map(p=><article className="card" key={p.id}><h3>{p.reference}</h3>
        <p>{p.starts} <LocalText value={"to"} /> {p.ends} · {p.currency} {p.gross}</p>{p.entries.map(e=><p key={e.id}>{e.reference} · <WorkflowState value={e.status} /></p>)}
        {p.entries.every(e=>e.status==="reversed") && (p.policies.length>0 ? <Form method="post"><input type="hidden" name="intent" value="payroll_enter"/>
          <input type="hidden" name="item" value={p.id}/><input type="hidden" name="attempt" value={key}/><label><LocalText value={"Approved payroll posting policy"} /><select name="policy" required>
            {p.policies.map(v=><option key={v.id} value={v.id}>{v.label} · {v.version}</option>)}</select></label>
          <label><LocalText value={"Journal reference"} /><input name="reference" minLength={4} maxLength={140} required/></label><button><LocalText value={"Enter gross payroll liability"} /></button></Form> :
          <p><LocalText value={"A matching approved payroll policy and account mapping are required."} /></p>)}</article>)}</section>}
      {cancellations.length>0 && <section><h2><LocalText value={"Case cancellation reconciliation"} /></h2><ul>{cancellations.map(id=><li key={id}><Link to={"/employment/"+id+"/cancellation?org="+org}><LocalText value={"Review cancellation ·"} /> {id}</Link></li>)}</ul></section>}
      {bills.length>0 && <section aria-label={operationalLabel("Supplier settlements")}><h2><LocalText value={"Supplier settlements"} /></h2>
        {bills.map(row=><article className="card" key={row.order}><h3>{row.title}</h3><MarketplaceInvoice row={row} attempt={key}/></article>)}</section>}
      {ticketOrders.length > 0 && <section><h2><LocalText value={"Ticket fees and refunds"} /></h2><ul>{ticketOrders.map(id => <li key={id}><Link relative="path" to={"../orders/" + id + "/tickets"}><LocalText value={"Review ticket settlement ·"} /> {id}</Link></li>)}</ul></section>}
      {settlements.length>0 && <section><h2><LocalText value={"Employment settlements"} /></h2><ul>{settlements.map(row=><li key={row.item}><Link to={"/employment/"+row.item+"/review"}><LocalText value={"Review settlement ·"} /> {row.item}</Link></li>)}</ul></section>}
      <p>
        <LocalText value={"Each entry uses the approved policy amount and currency. Posting and reconciliation require separate reviewers."} />
      </p>
      {result && <p role="status"><LocalText value={result.message} /></p>}
      {summary.length > 0 && <section aria-label={operationalLabel("Book balances")}>
        <h2><LocalText value={"Book balances"} /></h2>
        {summary.map((book) => <article className="card" key={book.book + "/" + book.currency}>
          <h3>{book.book} · {book.currency}</h3>
          <dl>
            <dt><LocalText value={"Awaiting posting"} /></dt><dd>{book.pending.amount} · {book.pending.count} {operationalLabel(book.pending.count === 1 ? "entry" : "entries")}</dd>
            <dt><LocalText value={"Posted, awaiting reconciliation"} /></dt><dd>{book.posted.amount} · {book.posted.count} {operationalLabel(book.posted.count === 1 ? "entry" : "entries")}</dd>
            <dt><LocalText value={"Reconciled"} /></dt><dd>{book.reconciled.amount} · {book.reconciled.count} {operationalLabel(book.reconciled.count === 1 ? "entry" : "entries")}</dd>
          </dl>
        </article>)}
      </section>}
      {journal ? <FinanceJournals desk={journal} policies={q.policies} canEnter={q.entry} canApprove={q.approve} attempt={key} /> : <p role="status"><LocalText value={"Accounting journals are temporarily unavailable."} /></p>}
      {fees.length > 0 && <h2><LocalText value={"Case stage payments"} /></h2>}
      {fees.map(fee => <article key={fee.item + ":" + fee.step} className="card">
        <h3>{fee.label}</h3>
        <p><LocalText value={"Case"} /> {fee.item} · {fee.version} · {fee.currency} {fee.amount}</p>
        {fee.settled ? <p><LocalText value={"Reconciled"} /></p> : fee.pending ? <p><LocalText value={"Awaiting financial review"} /></p> : (
          <Form method="post">
            <input type="hidden" name="intent" value="case_fee" />
            <input type="hidden" name="item" value={fee.item} />
            <input type="hidden" name="step" value={fee.step} />
            <input type="hidden" name="key" value={fee.key} />
            <label><LocalText value={"Receipt reference"} /><input name="reference" minLength={4} maxLength={140} required /></label>
            <button><LocalText value={"Record stage receipt"} /></button>
          </Form>
        )}
      </article>)}
      {q.entry &&
        (q.policies.length ? (
          <Form method="post">
            <input type="hidden" name="intent" value="enter" />
            <input type="hidden" name="key" value={key} />
            <label>
              <LocalText value={"Approved policy"} />
              <select name="id">
                {q.policies.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label} · {p.version} · {p.currency} {p.amount}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <LocalText value={"Receipt reference"} />
              <input name="reference" minLength={4} maxLength={140} required />
            </label>
            <button className="button"><LocalText value={"Create entry"} /></button>
          </Form>
        ) : (
          <p><LocalText value={"No approved payment policy is in effect."} /></p>
        ))}
      <h2><LocalText value={"Entries"} /></h2>
      {q.entries.length === 0 && <p><LocalText value={"No ledger entries."} /></p>}
      {q.entries.map((e) => (
        <article className="card" key={e.id}>
          <h3>
            {e.currency} {e.amount}
          </h3>
          <p>
            {e.reference} · {e.book} · {e.version}
            {e.historical && <> · <LocalText value={"Historical import"} /></>}
          </p>
          <p>
            {e.reconciled
              ? operationalLabel("Reconciled")
              : e.posted
                ? operationalLabel("Posted")
                : operationalLabel("Awaiting approval")}
          </p>
          {((q.approve && e.canPost) || (q.reconcile && e.canReconcile)) && (
            <Form method="post">
              <input type="hidden" name="id" value={e.id} />
              <button
                className="button"
                name="intent"
                value={e.canPost ? "post" : "reconcile"}
              >
                {e.canPost ? operationalLabel("Approve posting") : operationalLabel("Reconcile")}
              </button>
            </Form>
          )}
          {q.entry && e.canReverse && (
            <Form method="post">
              <input type="hidden" name="intent" value="reverse" />
              <input type="hidden" name="id" value={e.id} />
              <input type="hidden" name="key" value={key} />
              <label>
                <LocalText value={"Correction reference"} />
                <input
                  name="reference"
                  minLength={4}
                  maxLength={140}
                  required
                />
              </label>
              <button><LocalText value={"Request reversal"} /></button>
            </Form>
          )}
        </article>
      ))}
    </section>
  );
}
