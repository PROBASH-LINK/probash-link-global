import {
  Form,
  Link,
  useLoaderData,
  redirect,
  data,
  type ActionFunctionArgs,
  type LoaderFunctionArgs,
} from "react-router";
import { member, posted } from "../../.server/platform";
type Entry = {
  id: string;
  kind: string;
  title: string;
  status: string;
  created_at: string;
};
export async function loader({ request }: LoaderFunctionArgs) {
  const { client, headers } = await member(request);
  const { data: rows, error } = await client.rpc("global_tracking");
  if (error) throw data("Tracking unavailable", { status: 503, headers });
  const active = await client.rpc("global_activation_available", {
    target: null,
  });
  return data(
    { rows: rows as Entry[], activation: active.data === true },
    { headers },
  );
}
export async function action({ request }: ActionFunctionArgs) {
  await posted(request);
  const { client, headers } = await member(request);
  const { error } = await client.auth.signOut({ scope: "local" });
  if (error) throw data("Unable to sign out", { status: 503, headers });
  return redirect("/login", { headers });
}
import { useLabel, WorkflowState } from "../../components/Language";
export default function Track() {
  const label = useLabel();
  const { rows, activation } = useLoaderData<typeof loader>();
  return (
    <section className="wrap page">
      <div className="workspaceMast">
        <p>{label("Client workspace")}</p>
        <h1>{label("Application tracking")}</h1>
        <span>{rows.length} {label("applications and service requests")}</span>
      </div>
      {rows.length === 0 ? (
        <p>{label("No applications or service requests yet.")}</p>
      ) : (
        <ul className="trackingRecords">
          {rows.map((r) => (
            <li key={r.id}>
              <div><bdi>{r.title}</bdi><time dateTime={r.created_at}>{new Date(r.created_at).toISOString().slice(0, 10)}</time></div>
              <span className="trackingState">{r.status === "shortlisted"
                ? label("Initial review: shortlisted") : <WorkflowState value={r.status} />}</span>
              {r.kind === "application" && <Link to={"/track/documents/" + r.id}>{label("Private documents")} →</Link>}
            </li>
          ))}
        </ul>
      )}
      <div className="clientLinks">
        <Link to="/track/hiring">{label("My career interviews and offers")} →</Link>
        <br />
        <Link to="/track/orders">{label("My service orders")} →</Link>
        <br />
        {activation && (
          <Link to="/recruitment/activation">{label("My recruitment activation")}</Link>
        )}
        <Link to="/track/cases">{label("My employment cases")} →</Link>
        <br />
        <Link to="/account">{label("Profile & security")}</Link>
        <br />
        <Link to="/workspace">{label("Open assigned workspaces")} →</Link>
        <Link to="/track/appeals">{label("My appeals")}</Link>
        <Link to="/complaints">{label("Submit a complaint")}</Link>
      </div>
      <Form method="post">
        <button>{label("Sign out")}</button>
      </Form>
    </section>
  );
}
