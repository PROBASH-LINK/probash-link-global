import { data, Form, Link, useLoaderData, type LoaderFunctionArgs } from "react-router";
import { z } from "zod";
import { member } from "../../.server/platform";
import { LocalText } from "../../components/Language";

const filter = z.object({
  from: z.iso.date(),
  until: z.iso.date(),
  event: z.union([z.string().trim().regex(/^[a-z][a-z0-9_.]{1,79}$/), z.literal("")]),
  resource: z.union([z.uuid(), z.literal("")]),
  before: z.union([z.string().regex(/^[1-9][0-9]{0,18}$/), z.literal("")]),
});
const auditPage = z.object({
  rows: z.array(z.object({ id: z.string(), date: z.string(), event: z.string(), actor: z.uuid(), resource: z.uuid() })),
  next: z.string().nullable(),
});
export async function loader({ request, params }: LoaderFunctionArgs) {
  const { client, headers } = await member(request);
  const org = z.uuid().safeParse(params.org);
  if (!org.success) throw data("Organization unavailable", { status: 404, headers });
  const url = new URL(request.url);
  const current = new Date();
  const beginning = new Date(current);
  beginning.setUTCDate(beginning.getUTCDate() - 29);
  const criteria = {
    from: url.searchParams.get("from") ?? beginning.toISOString().slice(0, 10),
    until: url.searchParams.get("until") ?? current.toISOString().slice(0, 10),
    event: url.searchParams.get("event") ?? "",
    resource: url.searchParams.get("resource") ?? "",
    before: url.searchParams.get("before") ?? "",
  };
  const path = "/organization/" + org.data + "/audit";
  const parsed = filter.safeParse(criteria);
  if (!parsed.success || criteria.before && BigInt(criteria.before) > 9223372036854775807n) {
    return data({ criteria, path, rows: [], next: null, error: "Check the dates, event code and record ID." }, { status: 400, headers });
  }
  const x = parsed.data;
  const result = await client.rpc("global_organization_audit", {
    target: org.data, from_day: x.from, last_day: x.until, event_filter: x.event || null,
    resource_filter: x.resource || null, before_id: x.before || null,
  });
  if (result.error?.code === "22023") {
    return data({ criteria, path, rows: [], next: null, error: "Choose an audit date range of up to 93 calendar days." }, { status: 400, headers });
  }
  const page = auditPage.safeParse(result.data);
  if (result.error || !page.success) throw data("Organization audit unavailable", { status: result.error?.code === "42501" ? 403 : 503, headers });
  return data({ criteria, path, ...page.data, error: null }, { headers });
}

export default function OrganizationAudit() {
  const { criteria, path, rows, next, error } = useLoaderData<typeof loader>();
  return <section className="wrap page narrow">
    <h1><LocalText value="Organization audit history" /></h1>
    <Form method="get" action={path}>
      <label><LocalText value="From (UTC)" /><input type="date" name="from" defaultValue={criteria.from} required /></label>
      <label><LocalText value="Through (UTC)" /><input type="date" name="until" defaultValue={criteria.until} required /></label>
      <label><LocalText value="Event code" /><input name="event" defaultValue={criteria.event} maxLength={80} /></label>
      <label><LocalText value="Record ID" /><input name="resource" defaultValue={criteria.resource} maxLength={36} /></label>
      <button><LocalText value="Apply filters" /></button>
    </Form>
    {error && <p role="status"><LocalText value={error} /></p>}
    {!error && !rows.length && <p><LocalText value="No audit events in this range." /></p>}
    <ul>{rows.map(row => <li key={row.id}>
      <p><strong><bdi>{row.event}</bdi></strong> · <time dateTime={row.date}>{new Date(row.date).toUTCString()}</time></p>
      <p><LocalText value="Actor ID" /> · <bdi>{row.actor}</bdi><br />
        <LocalText value="Record ID" /> · <bdi>{row.resource}</bdi></p>
    </li>)}</ul>
    {next && <Link to={path + "?" + new URLSearchParams({ ...criteria, before: next }).toString()}><LocalText value="Older events" /></Link>}
  </section>;
}
