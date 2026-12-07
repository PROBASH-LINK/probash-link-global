import { LocalText, useLabel } from "../../components/Language";
import { randomUUID } from "node:crypto";
import {
  Form,
  Link,
  data,
  redirect,
  useLoaderData,
  useActionData,
  type LoaderFunctionArgs,
  type ActionFunctionArgs,
} from "react-router";
import { z } from "zod";
import { member, posted } from "../../.server/platform";

import { counts, operatingMetrics, type Report } from "../../core/executive-report";

export const headers = () => ({
  "Cache-Control": "private, no-store",
  "Referrer-Policy": "no-referrer",
});
export async function loader({ request, params }: LoaderFunctionArgs) {
  const { client, headers } = await member(request);
  const url = new URL(request.url),
    selected = url.searchParams.get("report");
  if (
    !z.uuid().safeParse(params.org).success ||
    (selected && !z.uuid().safeParse(selected).success)
  )
    throw data("Unknown report.", { status: 404, headers });
  const result = await client.rpc("global_executive_reports", {
    target: params.org,
    selected,
  });
  if (result.error)
    throw data("Report unavailable.", {
      status: result.error.code === "42501" ? 403 : 503,
      headers,
    });
  const rows = result.data as Report[],
    current = selected ? rows.find(row => row.id === selected) : null;
  if (selected && !current) throw data("Report unavailable.", {status: 404, headers});
  return data(
    {
      rows,
      current,
      org: params.org!,
      attempt: randomUUID(),
      today: new Date().toISOString().slice(0, 10),
    },
    { headers },
  );
}
export async function action({ request, params }: ActionFunctionArgs) {
  const fields = await posted(request),
    { client, headers } = await member(request);
  const organization = z.uuid().safeParse(params.org);
  if (!organization.success)
    return data({ message: "Unknown report." }, { status: 404, headers });

  const v = z
    .object({ first: z.iso.date(), last: z.iso.date(), attempt: z.uuid() })
    .safeParse(fields);
  const today = new Date().toISOString().slice(0, 10);
  if (!v.success || v.data.first > v.data.last || v.data.last > today ||
    Date.parse(v.data.last) - Date.parse(v.data.first) > 365 * 86_400_000)
    return data(
      { message: "Choose a valid UTC date range." },
      { status: 400, headers },
    );
  const result = await client.rpc("global_create_executive_report", {
    target: organization.data,
    first_day: v.data.first,
    last_day: v.data.last,
    attempt: v.data.attempt,
  });
  if (result.error)
    return data(
      {
        message:
          "Check your executive session and the requested reporting period.",
      },
      { status: result.error.code === "42501" ? 403 : 400, headers },
    );
  return redirect(
    "/executive/reports/" + organization.data + "?report=" + result.data,
    { headers },
  );
}
export default function Reports() {
  const text = useLabel();
  const { rows, current, org, attempt, today } = useLoaderData<typeof loader>(),
    result = useActionData<typeof action>();
  return (
    <section className="wrap page narrow">
      <Link to={"/executive?org=" + org + "#operating-overview"}>← {text("Executive workspace")}</Link>
      <h1>{text("Organization report")}</h1>
      <p>{text("Organization reference")} · {org}</p>
      {result && <p role="alert">{text(result.message ?? "")}</p>}
      {current?.metrics ? (
        <article className="card">
          <h2>
            {current.first_day} <LocalText value={"to"} /> {current.last_day} UTC
          </h2>
          <p>{text("Snapshot taken")} {current.generated_at}</p>
          <dl>
            {counts.map(([key, label, source]) => (
              <div key={key}>
                <dt>{text(label)}</dt>
                <dd>
                  {current.metrics![key]} · {source}
                </dd>
              </div>
            ))}
          </dl>
          <h3>{text("Operating indicators")}</h3>
          {current.metrics.operating ? <dl>{current.metrics.operating.map(row=><div key={row.id+row.unit}>
            <dt>{text(operatingMetrics[row.id][0])}</dt><dd>{row.value===null?text("Unavailable"):row.value+" "+row.unit} · {operatingMetrics[row.id][1]}</dd>
          </div>)}</dl>:<p>{text("These indicators were not collected in this saved report.")}</p>}
          <h3>{text("Reconciled ledger")}</h3>
          {current.metrics.ledger.length ? (
            current.metrics.ledger.map((row) => (
              <p key={row.currency + row.book}>
                {row.book} · {row.net} {row.currency} · {row.entries} <LocalText value={"reconciled entries"} />
              </p>
            ))
          ) : (
            <p>{text("No reconciled entries in this period.")}</p>
          )}
          <a href={"/executive/reports/" + org + "/" + current.id + "/csv"}>{text("Download report CSV")}</a>{" "}
          · <Link to={"/executive/reports/" + org}>{text("All reports")}</Link>
        </article>
      ) : (
        <>
          <Form method="post">
            <input type="hidden" name="attempt" value={attempt} />
            <label>{text("First day (UTC)")}<input
                type="date"
                name="first"
                max={today}
                defaultValue={today}
                required
              />
            </label>
            <label>{text("Last day (UTC)")}<input
                type="date"
                name="last"
                max={today}
                defaultValue={today}
                required
              />
            </label>
            <button>{text("Save report")}</button>
          </Form>
          <h2>{text("Saved reports")}</h2>
          {rows.length ? (
            <ul>
              {rows.map((row) => (
                <li key={row.id}>
                  <Link to={"?report=" + row.id}>
                    {row.first_day} <LocalText value={"to"} /> {row.last_day} · {row.generated_at}
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p>{text("No saved reports for this organization.")}</p>
          )}
        </>
      )}
    </section>
  );
}
