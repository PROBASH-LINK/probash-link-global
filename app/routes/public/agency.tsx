import { Link, useLoaderData, type LoaderFunctionArgs } from "react-router";
import { useLabel } from "../../components/Language";
import { catalog } from "../../.server/platform";
export async function loader({ request, params }: LoaderFunctionArgs) {
  const { organizations, listings } = await catalog(request);
  const organization = organizations.find((o) => o.id === params.id);
  if (!organization) throw new Response(null, { status: 404 });
  const unique =
    organizations.filter((o) => o.name === organization.name).length === 1;
  return {
    organization,
    openings: unique
      ? listings.filter((l) => l.organization === organization.name)
      : [],
    unique,
  };
}
export default function Agency() {
  const label = useLabel();
  const { organization, openings, unique } = useLoaderData<typeof loader>();
  return (
    <section className="wrap page narrow">
      <Link className="back" to="/directory">
        ← {label("Agency directory")}
      </Link>
      <p className="eyebrow">{label("Public organization profile")}</p>
      <h1>{organization.name}</h1>
      <p>
        {label(
          "For registration documents or service terms, contact support and quote the organization name.",
        )}
      </p>
      <h2>{label("Published openings")}</h2>
      {openings.length ? (
        <ul className="linklist">
          {openings.map((o) => (
            <li key={o.id}>
              <Link to={"/" + o.kind + "/" + o.id}>
                {o.title} · {o.location}
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <p>
          {label(
            unique
              ? "No published openings."
              : "An unambiguous organization reference is required to display listings.",
          )}
        </p>
      )}
      <Link className="button" to="/contact">
        {label("Contact support")}
      </Link>
    </section>
  );
}
