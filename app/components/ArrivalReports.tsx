import { useLabel, LocalText, WorkflowState } from "./Language";
import { Form } from "react-router";

export type ArrivalReport = { id: string; item: string; milestone: string; evidence: string; decision: string | null; reviewRef: string | null; canReview: boolean };

export function ArrivalReports({ reports }: { reports: ArrivalReport[] }) {
  const operationalLabel = useLabel();
  if (!reports.length) return null;
  return <section><h3><LocalText value={"Post-arrival reports"} /></h3>
    {reports.map(row => <article key={row.id}>
      <h4><WorkflowState value={row.milestone.replaceAll("_", " ")} /></h4>
      <p>{row.decision ? <WorkflowState value={row.decision} /> : operationalLabel("Awaiting verification")} <LocalText value={"· Evidence"} /> {row.evidence}</p>
      {row.reviewRef && <p><LocalText value={"Review reference ·"} /> {row.reviewRef}</p>}
      {row.canReview && <Form method="post">
        <input type="hidden" name="intent" value="review_arrival" />
        <input type="hidden" name="report" value={row.id} />
        <label><LocalText value={"Review reference"} /><input name="reference" required minLength={4} maxLength={180} /></label>
        <button name="outcome" value="verified"><LocalText value={"Verify report"} /></button>
        <button name="outcome" value="returned"><LocalText value={"Return for correction"} /></button>
      </Form>}
    </article>)}
  </section>;
}
