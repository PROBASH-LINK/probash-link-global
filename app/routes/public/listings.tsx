import { Link, useLoaderData, type LoaderFunctionArgs } from "react-router";
import { useSearchParams } from "react-router";
import { MarketSearch, WorkTopics } from "../../components/MarketDiscovery";
import { marketFilters, professions, publishedMatches, publishedWorkImage, workTopics } from "../../config/discovery";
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
import { useLabel, useText } from "../../components/Language";
export default function Listings() {
  const label = useLabel();
  const t = useText();
  const { kind, rows: published } = useLoaderData<typeof loader>();
  const [search] = useSearchParams();
  const params = marketFilters(search);
  const rows = publishedMatches(published, params);
  const sort = params.get("sort");
  if (sort === "name") rows.sort((first, second) => first.title.localeCompare(second.title));
  if (sort === "country") rows.sort((first, second) => first.location.localeCompare(second.location) || first.title.localeCompare(second.title));
  const topic = workTopics.find((work) => work.id === params.get("work"));
  return (
    <section className="wrap page">
      <p className="eyebrow">{label("Opportunity directory")}</p>
      <h1>{label(kind === "jobs" ? "Overseas jobs" : "Corporate careers")}</h1>
      <p className="lead">
        {kind === "jobs"
          ? label("Find opportunities through participating recruiting organizations.")
          : label("Explore employment within PROBASH LINK and its partner organizations.")}
      </p>
      <MarketSearch sortable params={params} action={"/" + kind} agencies={published.map((row) => row.organization)} />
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
      {kind === "jobs" && (
        <section aria-labelledby="work-topics-title" className="workTopics">
          <h2 id="work-topics-title">{t("Types of work", "কাজের ধরন", "أنواع العمل")}</h2>
          <WorkTopics params={params} />
          {topic && <p>
            {t("Published openings for", "প্রকাশিত চাকরির ধরন", "الوظائف المنشورة لفئة")} <strong>{t(topic.title[0], topic.title[1], topic.title[2])}</strong>
            {" · "}<Link to={{ pathname: "/work-permits/" + topic.id, search: params.toString() }}>
              {t("Read the work guide", "কাজের নির্দেশিকা", "دليل هذا العمل")}
            </Link>
          </p>}
        </section>
      )}
      <p className="resultTotal" role="status">{t("Published results", "প্রকাশিত ফলাফল", "النتائج المنشورة")} · {rows.length}</p>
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
            {publishedWorkImage(x) && <img className="serviceArt" src={"/images/" + publishedWorkImage(x) + ".webp"} alt="" loading="lazy" />}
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
