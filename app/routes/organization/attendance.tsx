import { useLabel, LocalText } from "../../components/Language";
import { randomUUID } from "node:crypto";
import { Form, Link, data, useActionData, useLoaderData, useNavigation, type LoaderFunctionArgs, type ActionFunctionArgs } from "react-router";
import { z } from "zod";
import { member, posted } from "../../.server/platform";

type Interval = { id: string; started_at: string; ended_at: string | null };
export async function loader({ request, params }: LoaderFunctionArgs) {
  const { client, headers } = await member(request);
  if (!z.uuid().safeParse(params.org).success) throw data("Organization unavailable.", { status: 404, headers });
  const result = await client.rpc("global_my_attendance", { target: params.org });
  if (result.error) throw data("Attendance unavailable.", { headers, status: result.error.code === "42501" ? 403 : 503 });
  return data({ rows: result.data as Interval[], attempt: randomUUID(), org: params.org }, { headers });
}
const change = z.object({ item: z.uuid(), operation: z.enum(["in","out"]) });
export async function action({ request, params }: ActionFunctionArgs) {
  const { client, headers } = await member(request);
  const input = change.safeParse(await posted(request));
  if (!input.success || !z.uuid().safeParse(params.org).success)
    return data({ message: "Invalid attendance request." }, { status: 400, headers });
  const result = await client.rpc("global_record_attendance", { target: params.org, ...input.data });
  if (result.error) return data({ message: "Unable to record attendance. Check your latest interval and access." }, {
    headers, status: result.error.code === "42501" ? 403 : result.error.code === "23505" ? 409 : 503,
  });
  return data({ message: input.data.operation === "in" ? "Clock-in recorded." : "Clock-out recorded." }, { headers });
}

export default function Attendance() {
  const operationalLabel = useLabel();
  const { rows, attempt, org } = useLoaderData<typeof loader>();
  const response = useActionData<typeof action>();
  const navigation = useNavigation();
  const open = rows.find(row => row.ended_at === null);
  return <section className="wrap page narrow">
    <Link to={"/organization/" + org}><LocalText value={"← Organization workspace"} /></Link>
    <h1><LocalText value={"My attendance"} /></h1>
    <Link to={"/organization/"+org+"/timesheets"}><LocalText value={"My shifts and timesheet corrections"} /></Link>
    {response && <p role="status">{operationalLabel(response.message ?? "")}</p>}
    <Form method="post">
      <input type="hidden" name="item" value={open?.id ?? attempt} />
      <button className="button" name="operation" value={open ? "out" : "in"} disabled={navigation.state !== "idle"}>
        {open ? operationalLabel("Clock out") : operationalLabel("Clock in")}
      </button>
    </Form>
    <h2><LocalText value={"Recent attendance"} /></h2>
    {!rows.length && <p><LocalText value={"No attendance has been recorded for this organization."} /></p>}
    <ol>{rows.map(row => <li key={row.id}>
      <time dateTime={row.started_at}>{new Date(row.started_at).toUTCString()}</time>
      {" — "}{row.ended_at
        ? <time dateTime={row.ended_at}>{new Date(row.ended_at).toUTCString()}</time>
        : operationalLabel("Clocked in")}
    </li>)}</ol>
  </section>;
}
