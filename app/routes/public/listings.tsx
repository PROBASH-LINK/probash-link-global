import { Link, useLoaderData, type LoaderFunctionArgs } from "react-router";
import { useSearchParams } from "react-router";
import { MarketSearch } from "../../components/MarketDiscovery";
import { professions, publishedMatches } from "../../config/discovery";
import { catalog } from "../../.server/platform";
export async function loader({ request }: LoaderFunctionArgs) {
  const kind = new URL(request.url).pathname.startsWith("/jobs")
    ? "jobs"
    : "careers";
  return {
    kind,
    rows: (await catalog(request)).listings.filter((x) => x.kind === kind),
  };
}
export const meta = ({ data }: { data?: { kind: string } }) => [
  {
    title:
      (data?.kind === "jobs" ? "Overseas jobs" : "Corporate careers") +
      " | PROBASH LINK",
  },
];
import { useLabel } from "../../components/Language";
export default function Listings() {
  const label = useLabel();
  const { kind, rows: published } = useLoaderData<typeof loader>();
  const [params] = useSearchParams();
  const rows = publishedMatches(published, params);
  return (
    <section className="wrap page">
      <p className="eyebrow">{label("Opportunity directory")}</p>
      <h1>{label(kind === "jobs" ? "Overseas jobs" : "Corporate careers")}</h1>
      <p className="lead">
        {kind === "jobs"
          ? label("Find opportunities through participating recruiting organizations.")
          : label("Explore employment within PROBASH LINK and its partner organizations.")}
      </p>
      <p className="notice">{label("Local development catalogue · Synthetic vacancies")}</p>
      <MarketSearch params={params} action={"/" + kind} agencies={published.map((row) => row.organization)} />
      {kind === "jobs" && <div className="jobCategories" role="group" aria-label={label("Professions")}>
        {professions.map((profession) => {
          const next = new URLSearchParams(params);
          const selected = params.get("profession") === profession.id;
          if (selected) next.delete("profession"); else next.set("profession", profession.id);
          return <Link key={profession.id} to={{ pathname: "/jobs", search: next.toString() }} aria-current={selected || undefined}>
            {label(profession.name)}
          </Link>;
        })}
      </div>}
      <div className="cards">
        {rows.map((x) => (
          <Link
            to={{
              pathname: "/" + kind + "/" + x.id,
              search: params.toString(),
            }}
            key={x.id}
            className="card"
          >
            <small>{x.location}</small>
            <h2>{x.title}</h2>
            <p>{x.organization}</p>
            <b>{label("View opportunity →")}</b>
          </Link>
        ))}
      </div>
      {!rows.length && <p>{label("No published vacancies.")}</p>}
    </section>
  );
}
