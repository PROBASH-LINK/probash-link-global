import { Link } from "react-router";
import { useLoaderData, type LoaderFunctionArgs } from "react-router";
import { catalog } from "../../.server/platform";
export async function loader({ request }: LoaderFunctionArgs) {
  return (await catalog(request)).organizations;
}
export default function Directory() {
  const rows = useLoaderData<typeof loader>();
  return (
    <section className="wrap page">
      <p className="eyebrow">Organizations</p>
      <h1>Agency directory</h1>
      <Link to="/organizations/register">Register an organization →</Link>
      <p>Organizations with a published directory profile appear here.</p>
      <ul className="linklist">
        {rows.map((x) => (
          <li key={x.id}>{x.name}</li>
        ))}
      </ul>
      {!rows.length && <p>No published profiles.</p>}
    </section>
  );
}
