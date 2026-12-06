import { Form } from "react-router";

type Mapping = {id:string;policy:string;label:string;version:string;debit:string;credit:string;evidence:string;state:string;mine:boolean;receipt:string|null};
type Journal = {entry:string;reference:string;book:string;currency:string;amount:string;debit:string;credit:string;at:string;reversal:boolean};
export type JournalDesk = { mappings:Mapping[]; journals:Journal[] };

export default function FinanceJournals({desk,policies,canEnter,canApprove,attempt}: {
  desk:JournalDesk;policies:{id:string;label:string;version:string}[];canEnter:boolean;canApprove:boolean;attempt:string;
}) {
  const available=policies.filter(p=>!desk.mappings.some(m=>m.policy===p.id && m.version===p.version && m.state!=="declined"));
  return <section aria-label="Accounting journals">
    <h2>Accounting journals</h2>
    {desk.journals.length ? desk.journals.map(j=><article className="card" key={j.entry}>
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
