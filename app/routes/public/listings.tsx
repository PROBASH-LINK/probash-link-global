import { Link, useLoaderData, type LoaderFunctionArgs } from "react-router";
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
export default function Listings() {
  const { kind, rows } = useLoaderData<typeof loader>();
  return (
    <section className="wrap page">
      <p className="eyebrow">Opportunity directory</p>
      <h1>{kind === "jobs" ? "Overseas jobs" : "Corporate careers"}</h1>
      <p className="lead">
        {kind === "jobs"
          ? "Find opportunities through participating recruiting organizations."
          : "Explore employment within PROBASH LINK and its partner organizations."}
      </p>
      <p className="notice">
        Local development catalogue · Synthetic vacancies
      </p>
      <div className="cards">
        {rows.map((x) => (
          <Link to={"/" + kind + "/" + x.id} key={x.id} className="card">
            <small>{x.location}</small>
            <h2>{x.title}</h2>
            <p>{x.organization}</p>
            <b>View opportunity →</b>
          </Link>
        ))}
      </div>
      {!rows.length && <p>No published vacancies.</p>}
    </section>
  );
}
