import { Link, useLoaderData, type LoaderFunctionArgs } from "react-router";
import { catalog } from "../../.server/platform";
import {
  destinations,
  professions,
  publishedMatches,
} from "../../config/discovery";
import { PhotoDirectory } from "../../components/MarketDiscovery";

export async function loader({ request, params }: LoaderFunctionArgs) {
  const kind = new URL(request.url).pathname.startsWith("/countries")
    ? ("countries" as const)
    : ("professions" as const);
  const items = kind === "countries" ? destinations : professions;
  const item = items.find((x) => x.id === params.slug);
  if (params.slug && !item) throw new Response(null, { status: 404 });
  if (!item) return { kind, item: null, rows: [], filter: "" };
  const filter = new URLSearchParams({
    [kind === "countries" ? "country" : "profession"]: item.id,
  });
  const rows = publishedMatches(
    (await catalog(request)).listings.filter((x) => x.kind === "jobs"),
    filter,
  );
  return {
    kind,
    item: { name: item.name, image: item.image },
    rows,
    filter: filter.toString(),
  };
}
import { useLabel } from "../../components/Language";
export default function Discovery() {
  const label = useLabel();
  const { kind, item, rows, filter } = useLoaderData<typeof loader>();
  const groups =
    kind === "countries" && item
      ? professions
          .map((field) => ({
            ...field,
            count: rows.filter((row) => field.terms.test(row.title)).length,
          }))
          .filter((field) => field.count > 0)
      : [];
  const title =
    kind === "countries" ? "Country directory" : "Profession directory";
  return (
    <section className="wrap page">
      <p className="eyebrow">{label("Overseas recruitment")}</p>
      {item ? (
        <>
          <Link className="back" to={"/" + kind}>
            ← {label(title)}
          </Link>
          <div className="profileBanner">
            <img src={"/images/" + item.image + ".webp"} alt="" />
            <h1>{label(item.name)}</h1>
          </div>
          <h2>
            {label(
              kind === "countries"
                ? "Country report"
                : "Openings by profession",
            )}
          </h2>
          <p>
            {label(
              kind === "countries"
                ? "Published overseas openings for this destination"
                : "Published overseas openings for this profession",
            )}{" "}
            · <strong>{rows.length}</strong>
          </p>
          {kind === "countries" && (
            <p>
              {label(
                "Official country statistics and authority reports are awaiting verified sources.",
              )}
            </p>
          )}
          {groups.length > 0 && (
            <section aria-label={label("Openings by profession")}>
              <h3>{label("Openings by profession")}</h3>
              <ul className="countryBreakdown">
                {groups.map((group) => (
                  <li key={group.id}>
                    <Link to={"/jobs?" + filter + "&profession=" + group.id}>
                      {label(group.name)} <strong>{group.count}</strong>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {rows.length ? (
            <ul className="linklist">
              {rows.map((r) => (
                <li key={r.id}>
                  <Link to={"/jobs/" + r.id + "?" + filter}>
                    {r.title} · {r.organization}
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p>{label("No matching published openings.")}</p>
          )}
          <div className="actions">
            <Link className="button" to={"/jobs?" + filter}>
              {label("Search openings")}
            </Link>
            <Link to={"/work-permits?" + filter}>
              {label("Work permit services")}
            </Link>
            {kind === "countries" && (
              <>
                <Link to={"/travel?" + filter}>{label("Travel & tours")}</Link>
                <Link to={"/ticketing?" + filter}>{label("Air tickets")}</Link>
              </>
            )}
            <Link to="/directory">{label("Find an agency")}</Link>
          </div>
        </>
      ) : (
        <>
          <h1>{label(title)}</h1>
          <PhotoDirectory kind={kind} />
        </>
      )}
    </section>
  );
}
