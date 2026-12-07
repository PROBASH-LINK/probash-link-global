import { useLabel, WorkflowState } from "./Language";
import { Form, useSearchParams } from "react-router";
import { z } from "zod";
import { generalLedger, type PostedJournal } from "../core/general-ledger";

type Mapping = {id:string;policy:string;label:string;version:string;debit:string;credit:string;evidence:string;state:string;mine:boolean;receipt:string|null};
type Journal = PostedJournal;
export type JournalDesk = { mappings:Mapping[]; journals:Journal[] };

export default function FinanceJournals({desk,policies,canEnter,canApprove,attempt}: {
  desk:JournalDesk;policies:{id:string;label:string;version:string}[];canEnter:boolean;canApprove:boolean;attempt:string;
}) {
  const label = useLabel();
  const available=policies.filter(p=>!desk.mappings.some(m=>m.policy===p.id && m.version===p.version && m.state!=="declined"));
  return <section aria-label={label("Accounting journals")}>
    <h2>{label("Accounting journals")}</h2>
    {desk.journals.length > 0 && <GeneralLedger journals={desk.journals} />}
    {desk.journals.length ? desk.journals.map(j=><article className="card" id={"journal-" + j.entry} key={j.entry}>
      <h3>{j.reference}{j.reversal && " · " + label("Reversal")}</h3>
      <p>{j.book} · {j.at}</p>
      <dl><dt>{label("Debit ·")} {j.debit}</dt><dd>{j.currency} {j.amount}</dd><dt>{label("Credit ·")} {j.credit}</dt><dd>{j.currency} {j.amount}</dd></dl>
    </article>) : <p>{label("No journals posted under an approved account mapping.")}</p>}
    <details><summary>{label("Policy account mappings")}</summary>
      {desk.mappings.map(m=><article className="card" key={m.id}>
        <h3>{m.label} · {m.version}</h3><p>{label("Debit")} {m.debit} {label("· Credit")} {m.credit}</p><p><WorkflowState value={m.state} /> · {m.evidence}</p>
        {m.receipt && <p>{label("Decision reference ·")} {m.receipt}</p>}
        {canApprove && !m.mine && m.state==="pending" && <Form method="post">
          <input type="hidden" name="intent" value="mapping_decide" /><input type="hidden" name="id" value={m.id} />
          <label>{label("Decision reference")}<input name="proof" required minLength={4} maxLength={140}/></label>
          <button name="choice" value="approved">{label("Approve mapping")}</button><button name="choice" value="declined">{label("Decline mapping")}</button>
        </Form>}
      </article>)}
      {canEnter && available.length>0 && <Form method="post">
        <input type="hidden" name="intent" value="mapping_propose"/><input type="hidden" name="attempt" value={attempt}/>
        <label>{label("Policy version")}<select name="id">{available.map(p=><option key={p.id} value={p.id}>{p.label} · {p.version}</option>)}</select></label>
        <label>{label("Debit account code")}<input name="debit" required maxLength={40}/></label>
        <label>{label("Credit account code")}<input name="credit" required maxLength={40}/></label>
        <label>{label("Accounting policy reference")}<input name="proof" required minLength={4} maxLength={140}/></label>
        <button>{label("Propose account mapping")}</button>
      </Form>}
    </details>
  </section>;
}

function GeneralLedger({ journals }: { journals: PostedJournal[] }) {
  const label = useLabel();
  const [params] = useSearchParams();
  const from = params.get("ledgerFrom") ?? "", through = params.get("ledgerThrough") ?? "";
  const valid = [from, through].every(value => !value || z.iso.date().safeParse(value).success);
  let rows: ReturnType<typeof generalLedger> = [];
  let error = valid ? "" : "Enter valid calendar dates.";
  if (valid) {
    try { rows = generalLedger(journals, from, through); }
    catch (cause) { error = cause instanceof RangeError ? cause.message : "General ledger unavailable."; }
  }
  return <section aria-label={label("General ledger")}><h3>{label("General ledger")}</h3>
    <Form method="get"><label>{label("From (UTC)")}<input type="date" name="ledgerFrom" defaultValue={from} /></label>
      <label>{label("Through (UTC)")}<input type="date" name="ledgerThrough" defaultValue={through} /></label><button>{label("Show ledger period")}</button></Form>
    {error ? <p role="alert">{label(error)}</p> : <>
      <p>{label("Posted journals with approved account mappings. Opening and closing balances show debits less credits.")}</p>
      {!rows.length && <p>{label("No posted journals through the selected date.")}</p>}
      {rows.map(row => <details key={row.book + "/" + row.currency + "/" + row.account}>
        <summary>{row.book} · {row.currency} · {row.account} {label("· closing")} {row.closing}</summary>
        <dl><dt>{label("Opening balance")}</dt><dd>{row.opening}</dd><dt>{label("Period debits")}</dt><dd>{row.debit}</dd>
          <dt>{label("Period credits")}</dt><dd>{row.credit}</dd><dt>{label("Closing balance")}</dt><dd>{row.closing}</dd></dl>
        {row.lines.length ? <ul>{row.lines.map(line => <li key={line.entry + String(line.debit)}>
          <a href={"#journal-" + line.entry}>{line.date} · {line.reference}</a> · {label(line.debit ? "Debit" : "Credit")} {line.amount}{line.reversal && " · " + label("Reversal")}
        </li>)}</ul> : <p>{label("No movement in this period.")}</p>}
      </details>)}
    </>}
  </section>;
}
