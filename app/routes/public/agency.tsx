import { Link, useLoaderData, type LoaderFunctionArgs } from "react-router";
import { useLabel, useText } from "../../components/Language";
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
  const t = useText();
  const { organization, openings, unique } = useLoaderData<typeof loader>();
  return (
    <section className="wrap page narrow">
      <Link className="back" to="/directory">
        ← {label("Agency directory")}
      </Link>
      <div className="agencyBanner">
        <p className="officeKicker">{label("Public organization profile")}</p>
        <h1>
          <bdi>{organization.name}</bdi>
        </h1>
      </div>
      {unique && <dl className="agencyFacts">
        <div><dt>{label("Overseas jobs")}</dt><dd>{openings.filter(o => o.kind === "jobs").length}</dd></div>
        <div><dt>{label("Corporate careers")}</dt><dd>{openings.filter(o => o.kind === "careers").length}</dd></div>
      </dl>}
      <h2>{label("Published openings")}</h2>
      {openings.length ? (
        <ul className="linklist">
          {openings.map((o) => (
            <li key={o.id}>
              <Link to={"/" + o.kind + "/" + o.id}>
                <span>
                  <bdi>{o.title}</bdi> · <bdi>{o.location}</bdi>
                </span>
                <small>
                  {label(
                    o.kind === "jobs" ? "Overseas jobs" : "Corporate careers",
                  )}
                </small>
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
      <section id="registration" aria-labelledby="agency-registration-title">
        <h2 id="agency-registration-title">{t("Registration information", "নিবন্ধন তথ্য", "معلومات التسجيل")}</h2>
        <p>{label("For registration documents or service terms, contact support and quote the organization name.")}</p>
        <Link className="button" to="/contact">{label("Contact support")}</Link>{" "}
        <Link to="/directory?view=licences">{label("RL licence verification")} →</Link>
      </section>
    </section>
  );
}
