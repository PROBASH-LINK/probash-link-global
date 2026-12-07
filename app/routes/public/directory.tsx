import { Form, Link, useSearchParams } from "react-router";
import { useLoaderData, type LoaderFunctionArgs } from "react-router";
import { catalog } from "../../.server/platform";
export async function loader({ request }: LoaderFunctionArgs) {
  return (await catalog(request)).organizations;
}
import { useLabel } from "../../components/Language";
export default function Directory() {
  const label = useLabel();
  const published = useLoaderData<typeof loader>();
  const [params] = useSearchParams();
  const term = params.get("q") ?? "";
  const rows = published.filter((o) =>
    o.name.toLocaleLowerCase().includes(term.trim().toLocaleLowerCase()),
  );
  return (
    <section className="wrap page">
      <p className="eyebrow">{label("Organizations")}</p>
      <h1>{label("Agency directory")}</h1>
      <Link to="/organizations/register">{label("Register an organization →")}</Link>
      <p>{label("Organizations with a published directory profile appear here.")}</p>
      <Form method="get" className="directoryFilter" key={term}>
        <label>{label("Agency name")}<input name="q" type="search" defaultValue={term} />
        </label>
        <button className="button">{label("Search agencies")}</button>
      </Form>
      <ul className="linklist">
        {rows.map((x) => (
          <li key={x.id}>
            <Link to={"/directory/" + x.id}>{x.name} →</Link>
          </li>
        ))}
      </ul>
      {!rows.length && (
        <p>
          {term ? label("No matching published profiles.") : label("No published profiles.")}
        </p>
      )}
    </section>
  );
}
