import { Link } from "react-router";
import { useLabel } from "./Language";
import { counts, operatingMetrics, type Report } from "../core/executive-report";
import type { demandSummary } from "../core/demand-summary";

export function ExecutiveOverviewReport({ org, ...p }: { org: string; snapshot: Report | null; reportUnavailable: boolean;
  demand?: ReturnType<typeof demandSummary> | null; demandUnavailable?: boolean }) {
  const text = useLabel();
  return <>
<section id="operating-overview" className="deskPanel" aria-label={text("Latest report")}>
          <div className="executivePanelHeader"><h2>{text("Operating overview")}</h2>{org && <Link to={"/executive/reports/" + org}>{text("Business intelligence & exports")}</Link>}</div>
          {p.reportUnavailable ? (
            <p role="status">
              {text("The saved report is temporarily unavailable.")}
            </p>
          ) : p.snapshot?.metrics ? (
            <>
              <p>
                {p.snapshot.first_day} — {p.snapshot.last_day} UTC ·{" "}
                {text("Latest saved report")}
              </p>
              <dl className="reportGrid">
                {counts.map(([key, label]) => (
                  <div key={key}>
                    <dt>{text(label)}</dt>
                    <dd>{p.snapshot!.metrics![key]}</dd>
                  </div>
                ))}
              </dl>
              <div className="reportBars">
                {(p.snapshot.metrics.operating ?? []).map((row) => (
                  <div key={row.id + row.unit}>
                    <b>{text(operatingMetrics[row.id][0])}</b>
                    <span>
                      {row.value === null
                        ? text("Unavailable")
                        : row.value + " " + row.unit}
                    </span>
                    {row.value !== null &&
                      row.unit === "%" &&
                      Number.isFinite(Number(row.value)) && (
                        <meter
                          aria-label={text(operatingMetrics[row.id][0])}
                          min="0"
                          max="100"
                          value={Number(row.value)}
                        />
                      )}
                  </div>
                ))}
              </div>
              {p.snapshot.metrics.operating?.some(
                (row) => row.id === "stage_late" && Number(row.value) > 0,
              ) && (
                <p className="notice">
                  {text(
                    "Processing deadlines were missed in this reporting period. Review the case history and report dates.",
                  )}
                </p>
              )}
              <h3>{text("Reconciled balances")}</h3>
              {p.snapshot.metrics.ledger.length ? (
                <ul>
                  {p.snapshot.metrics.ledger.map((row) => (
                    <li key={row.book + row.currency}>
                      {row.book} · {row.net} {row.currency}
                    </li>
                  ))}
                </ul>
              ) : (
                <p>{text("No reconciled entries in this period.")}</p>
              )}
              <Link
                to={"/executive/reports/" + org + "?report=" + p.snapshot.id}
              >
                {text("Open this report and export")}
              </Link>
            </>
          ) : (
            <p>{text("No saved report for the selected organization.")}</p>
          )}
        </section>
        {(p.demand || p.demandUnavailable) && (
          <section className="deskPanel">
            <h2>{text("Country and profession demand")}</h2>
            <p>
              {text(
                "Employer-requested positions grouped by the country workflow and advertised profession.",
              )}
            </p>
            {p.demandUnavailable ? (
              <p role="status">
                {text("Demand records are temporarily unavailable.")}
              </p>
            ) : p.demand?.length ? (
              <div className="scrollTable">
                <table>
                  <caption>{text("Positions by decision")}</caption>
                  <thead>
                    <tr>
                      <th>{text("Country workflow")}</th>
                      <th>{text("Profession")}</th>
                      <th>{text("Approved")}</th>
                      <th>{text("Awaiting review")}</th>
                      <th>{text("Declined")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {p.demand.map((r) => (
                      <tr key={JSON.stringify([r.workflow, r.profession])}>
                        <th scope="row">{r.workflow}</th>
                        <td>{r.profession}</td>
                        <td>{r.approved}</td>
                        <td>{r.pending}</td>
                        <td>{r.declined}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p>{text("No employer demands recorded.")}</p>
            )}
          </section>
        )}
  </>;
}
