import { useLabel, LocalText, WorkflowState } from "./Language";
export type Revision = {
  id:string; reference:string; source:string; office:string; agency:string; officer:string; start:string; end:string;
  licence:string; terms:string; fingerprint:string; deadline:string; state:string;
  sourceSigned:string|null; officeSigned:string|null; maySign:boolean;
};

export function ContractRevision({ revision: r }: { revision: Revision }) {
  const operationalLabel = useLabel();
  const date = (s:string) => new Date(s).toUTCString();
  return <section aria-label={operationalLabel("Agreement revision")}>
    <h3>{r.reference}</h3><p>{r.source} → {r.office} · <WorkflowState value={r.state} /></p>
    <dl>
      <dt><LocalText value={"Effective term"} /></dt><dd>{date(r.start)} <LocalText value={"to"} /> {date(r.end)}</dd>
      <dt><LocalText value={"Licensed agency"} /></dt><dd>{r.agency} · {r.licence}</dd>
      <dt><LocalText value={"Designated officer"} /></dt><dd>{r.officer}</dd>
      <dt><LocalText value={"Terms for both parties"} /></dt><dd style={{whiteSpace:"pre-wrap"}}>{r.terms}</dd>
      <dt><LocalText value={"Revision fingerprint"} /></dt><dd style={{overflowWrap:"anywhere"}}>{r.fingerprint}</dd>
      <dt><LocalText value={"Signature and review deadline"} /></dt><dd>{date(r.deadline)}</dd>
      <dt>{r.source} <LocalText value={"signature"} /></dt><dd>{r.sourceSigned ? date(r.sourceSigned) : operationalLabel("Awaiting signature")}</dd>
      <dt>{r.office} <LocalText value={"signature"} /></dt><dd>{r.officeSigned ? date(r.officeSigned) : operationalLabel("Awaiting signature")}</dd>
    </dl>
  </section>;
}
