export type Revision = {
  id:string; reference:string; source:string; office:string; agency:string; officer:string; start:string; end:string;
  licence:string; terms:string; fingerprint:string; deadline:string; state:string;
  sourceSigned:string|null; officeSigned:string|null; maySign:boolean;
};

export function ContractRevision({ revision: r }: { revision: Revision }) {
  const date = (s:string) => new Date(s).toUTCString();
  return <section aria-label="Agreement revision">
    <h3>{r.reference}</h3><p>{r.source} → {r.office} · {r.state}</p>
    <dl>
      <dt>Effective term</dt><dd>{date(r.start)} to {date(r.end)}</dd>
      <dt>Licensed agency</dt><dd>{r.agency} · {r.licence}</dd>
      <dt>Designated officer</dt><dd>{r.officer}</dd>
      <dt>Terms for both parties</dt><dd style={{whiteSpace:"pre-wrap"}}>{r.terms}</dd>
      <dt>Revision fingerprint</dt><dd style={{overflowWrap:"anywhere"}}>{r.fingerprint}</dd>
      <dt>Signature and review deadline</dt><dd>{date(r.deadline)}</dd>
      <dt>{r.source} signature</dt><dd>{r.sourceSigned ? date(r.sourceSigned) : "Awaiting signature"}</dd>
      <dt>{r.office} signature</dt><dd>{r.officeSigned ? date(r.officeSigned) : "Awaiting signature"}</dd>
    </dl>
  </section>;
}
