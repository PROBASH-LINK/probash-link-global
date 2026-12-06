import { Form } from "react-router";

export type Dispute = {
  id:string; order:string; subject:string; reason:string; proof:string; scope:string; amount:string; currency:string;
  delivery:string|null; previous:string; response:string|null; decision:"resume"|"redeliver"|null; decisionRef:string|null;
  at:string; respond:boolean; review:boolean;
};
const outcomes = {resume:"Resume the previous order stage",redeliver:"Require a new delivery"};

export function OrderDispute({record:d}:{record:Dispute}) {
  return <section aria-label="Dispute evidence"><h4>Dispute opened {new Date(d.at).toUTCString()}</h4>
    <p>{d.reason}</p><dl>
      <dt>Customer evidence</dt><dd>{d.proof}</dd>
      <dt>Terms at filing</dt><dd>{d.scope} · {d.currency} {d.amount} · {d.previous}</dd>
      {d.delivery && <><dt>Original delivery receipt</dt><dd>{d.delivery}</dd></>}
      {d.response && <><dt>Provider response</dt><dd>{d.response}</dd></>}
      <dt>Decision</dt><dd>{d.decision ? outcomes[d.decision] : "Awaiting independent review"}</dd>
      {d.decisionRef && <><dt>Decision reasons and evidence</dt><dd>{d.decisionRef}</dd></>}
    </dl>
    {(d.respond || d.review) && <Form method="post">
      <input type="hidden" name="intent" value="dispute_decide"/><input type="hidden" name="id" value={d.id}/>
      <label>{d.review?"Decision reasons and evidence":"Response and evidence reference"}
        <textarea name="proof" required minLength={d.review?10:4} maxLength={400}/></label>
      {d.review ? <><button name="operation" value="resume">{outcomes.resume}</button>
        <button name="operation" value="redeliver">{outcomes.redeliver}</button></> :
        <button name="operation" value="respond">Record provider response</button>}
    </Form>}
  </section>;
}
