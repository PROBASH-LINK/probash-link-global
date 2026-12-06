import { Form, useSearchParams } from "react-router";
import { z } from "zod";
import { generalLedger, type PostedJournal } from "../core/general-ledger";

type Mapping = {id:string;policy:string;label:string;version:string;debit:string;credit:string;evidence:string;state:string;mine:boolean;receipt:string|null};
type Journal = PostedJournal;
export type JournalDesk = { mappings:Mapping[]; journals:Journal[] };

export default function FinanceJournals({desk,policies,canEnter,canApprove,attempt}: {
  desk:JournalDesk;policies:{id:string;label:string;version:string}[];canEnter:boolean;canApprove:boolean;attempt:string;
}) {
  const available=policies.filter(p=>!desk.mappings.some(m=>m.policy===p.id && m.version===p.version && m.state!=="declined"));
  return <section aria-label="Accounting journals">
    <h2>Accounting journals</h2>
    {desk.journals.length > 0 && <GeneralLedger journals={desk.journals} />}
    {desk.journals.length ? desk.journals.map(j=><article className="card" id={"journal-" + j.entry} key={j.entry}>
      <h3>{j.reference}{j.reversal && " · Reversal"}</h3>
      <p>{j.book} · {j.at}</p>
      <dl><dt>Debit · {j.debit}</dt><dd>{j.currency} {j.amount}</dd><dt>Credit · {j.credit}</dt><dd>{j.currency} {j.amount}</dd></dl>
    </article>) : <p>No journals posted under an approved account mapping.</p>}
    <details><summary>Policy account mappings</summary>
      {desk.mappings.map(m=><article className="card" key={m.id}>
        <h3>{m.label} · {m.version}</h3><p>Debit {m.debit} · Credit {m.credit}</p><p>{m.state} · {m.evidence}</p>
        {m.receipt && <p>Decision reference · {m.receipt}</p>}
        {canApprove && !m.mine && m.state==="pending" && <Form method="post">
          <input type="hidden" name="intent" value="mapping_decide" /><input type="hidden" name="id" value={m.id} />
          <label>Decision reference<input name="proof" required minLength={4} maxLength={140}/></label>
          <button name="choice" value="approved">Approve mapping</button><button name="choice" value="declined">Decline mapping</button>
        </Form>}
      </article>)}
      {canEnter && available.length>0 && <Form method="post">
        <input type="hidden" name="intent" value="mapping_propose"/><input type="hidden" name="attempt" value={attempt}/>
        <label>Policy version<select name="id">{available.map(p=><option key={p.id} value={p.id}>{p.label} · {p.version}</option>)}</select></label>
        <label>Debit account code<input name="debit" required maxLength={40}/></label>
        <label>Credit account code<input name="credit" required maxLength={40}/></label>
        <label>Accounting policy reference<input name="proof" required minLength={4} maxLength={140}/></label>
        <button>Propose account mapping</button>
      </Form>}
    </details>
  </section>;
}

function GeneralLedger({ journals }: { journals: PostedJournal[] }) {
  const [params] = useSearchParams();
  const from = params.get("ledgerFrom") ?? "", through = params.get("ledgerThrough") ?? "";
  const valid = [from, through].every(value => !value || z.iso.date().safeParse(value).success);
  let rows: ReturnType<typeof generalLedger> = [];
  let error = valid ? "" : "Enter valid calendar dates.";
  if (valid) {
    try { rows = generalLedger(journals, from, through); }
    catch (cause) { error = cause instanceof RangeError ? cause.message : "General ledger unavailable."; }
  }
  return <section aria-label="General ledger"><h3>General ledger</h3>
    <Form method="get"><label>From (UTC)<input type="date" name="ledgerFrom" defaultValue={from} /></label>
      <label>Through (UTC)<input type="date" name="ledgerThrough" defaultValue={through} /></label><button>Show ledger period</button></Form>
    {error ? <p role="alert">{error}</p> : <>
      <p>Posted journals with approved account mappings. Opening and closing balances show debits less credits.</p>
      {!rows.length && <p>No posted journals through the selected date.</p>}
      {rows.map(row => <details key={row.book + "/" + row.currency + "/" + row.account}>
        <summary>{row.book} · {row.currency} · {row.account} · closing {row.closing}</summary>
        <dl><dt>Opening balance</dt><dd>{row.opening}</dd><dt>Period debits</dt><dd>{row.debit}</dd>
          <dt>Period credits</dt><dd>{row.credit}</dd><dt>Closing balance</dt><dd>{row.closing}</dd></dl>
        {row.lines.length ? <ul>{row.lines.map(line => <li key={line.entry + String(line.debit)}>
          <a href={"#journal-" + line.entry}>{line.date} · {line.reference}</a> · {line.debit ? "Debit" : "Credit"} {line.amount}{line.reversal && " · Reversal"}
        </li>)}</ul> : <p>No movement in this period.</p>}
      </details>)}
    </>}
  </section>;
}
