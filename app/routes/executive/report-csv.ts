import { data, type LoaderFunctionArgs } from "react-router";
import { z } from "zod";
import { member } from "../../.server/platform";
import { counts, operatingMetrics, type Report } from "../../core/executive-report";

function csvField(value: string | number | undefined) {
  let field = String(value ?? "");
  if (/^\s*[=+@-]/.test(field) && !/^-?\d+(?:\.\d+)?$/.test(field)) field = "'" + field;
  return /[",\r\n]/.test(field) ? '"' + field.replaceAll('"', '""') + '"' : field;
}

export async function loader({ request, params }: LoaderFunctionArgs) {
  const { client, headers } = await member(request);
  if (
    !z.uuid().safeParse(params.org).success ||
    !z.uuid().safeParse(params.report).success
  )
    throw data("Unknown report.", { status: 404, headers });
  const result = await client.rpc("global_executive_reports", {
    target: params.org,
    selected: params.report,
  });
  if (result.error)
    throw data("Report unavailable.", {
      status: result.error.code === "42501" ? 403 : 503,
      headers,
    });
  const current = (result.data as Report[]).find(row => row.id === params.report);
  if (!current?.metrics)
    throw data("Report unavailable.", { status: 404, headers });
  const dimensions = [
    params.org,
    current.first_day,
    current.last_day,
    current.generated_at,
  ];
  const entries = [
    [
      "organization",
      "first_day_utc",
      "last_day_utc",
      "snapshot_time",
      "metric",
      "source",
      "currency",
      "book",
      "value",
    ],
    ...counts.map(([k, label, source]) => [
      ...dimensions,
      label,
      source,
      "",
      "",
      current.metrics![k],
    ]),
    ...(current.metrics.operating ?? []).map(row=>[
      ...dimensions, operatingMetrics[row.id][0], operatingMetrics[row.id][1]+" ("+row.unit+")",
      row.id==="spend" && row.value!==null ? row.unit : "", "", row.value ?? "Unavailable",
    ]),
    ...current.metrics.ledger.flatMap((row) => [
      [...dimensions, "Reconciled net", "Reconciled ledger entries", row.currency, row.book, row.net],
      [...dimensions, "Reconciled entry count", "Reconciled ledger entries", row.currency, row.book, row.entries],
    ]),
  ];
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("Content-Type", "text/csv; charset=utf-8");
  headers.set(
    "Content-Disposition",
    'attachment; filename="executive-report-' + current.id + '.csv"',
  );
  return new Response(entries.map((row) => row.map(csvField).join(",")).join("\r\n"), {
    headers,
  });
}
