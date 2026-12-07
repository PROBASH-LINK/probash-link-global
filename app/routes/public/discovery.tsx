import { Form, Link, useLoaderData, type LoaderFunctionArgs } from "react-router";
import { catalog } from "../../.server/platform";
import {
  destinations,
  marketFilters,
  marketPath,
  professions,
  publishedMatches,
} from "../../config/discovery";
import { PhotoDirectory } from "../../components/MarketDiscovery";

export async function loader({ request, params }: LoaderFunctionArgs) {
  const url = new URL(request.url);
  const kind = url.pathname.startsWith("/countries")
    ? ("countries" as const)
    : ("professions" as const);
  const items = kind === "countries" ? destinations : professions;
  const item = items.find((x) => x.id === params.slug);
  if (params.slug && !item) throw new Response(null, { status: 404 });
  const filter = marketFilters(url.searchParams);
  const section = url.searchParams.get("tab");
  const tab = kind === "countries" && (section === "agencies" || section === "preparation" || section === "faq") ? section : "work";
  const name = (url.searchParams.get("name") ?? "").trim().slice(0, 100);
  if (!item) return { kind, item: null, rows: [], agencies: [], filter: filter.toString(), tab, name };
  filter.set(kind === "countries" ? "country" : "profession", item.id);
  const { organizations, listings } = await catalog(request);
  const rows = publishedMatches(listings.filter((row) => row.kind === "jobs"), filter);
  const agencyCounts = new Map<string, number>();
  for (const row of rows) {
    agencyCounts.set(row.organization, (agencyCounts.get(row.organization) ?? 0) + 1);
  }
  const agencies = Array.from(agencyCounts, ([name, count]) => {
    const matches = organizations.filter((organization) => organization.name === name);
    return { name, count, id: matches.length === 1 ? matches[0].id : null };
  });
  return {
    kind,
    item: { name: item.name, image: item.image },
    rows,
    agencies,
    tab,
    name,
    filter: filter.toString(),
  };
}
import { useLabel, useText } from "../../components/Language";
export default function Discovery() {
  const label = useLabel();
  const t = useText();
  const { kind, item, rows, agencies, filter, tab, name } = useLoaderData<typeof loader>();
  const query = new URLSearchParams(filter);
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
          {kind === "countries" && (
            <nav className="workPermitTabs" aria-label={t("Country information", "দেশের তথ্য", "معلومات البلد")}>
              {[
                ["work", t("Work types", "কাজের ধরন", "أنواع العمل")],
                ["agencies", t("Agencies", "এজেন্সি", "الوكالات")],
                ["preparation", t("Preparation", "প্রস্তুতি", "الاستعداد")],
                ["faq", t("Questions", "সাধারণ প্রশ্ন", "الأسئلة")],
              ].map(([id, caption]) => {
                const next = new URLSearchParams(query);
                if (id !== "work") next.set("tab", id);
                return <Link key={id} to={{ search: next.toString() }} aria-current={tab === id ? "page" : undefined} preventScrollReset>{caption}</Link>;
              })}
            </nav>
          )}
          {(tab === "work" || tab === "agencies") && <>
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
          {tab === "work" && groups.length > 0 && (
            <section aria-label={label("Openings by profession")}>
              <h3>{label("Openings by profession")}</h3>
              <ul className="countryBreakdown">
                {groups.map((group) => (
                  <li key={group.id}>
                    <Link to={marketPath("/jobs", new URLSearchParams({ ...Object.fromEntries(query), profession: group.id }))}>
                      {label(group.name)} <strong>{group.count}</strong>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {kind === "countries" && agencies.length > 0 && (
            <section aria-labelledby="country-agencies">
              <h3 id="country-agencies">{t("Openings by agency", "এজেন্সিভিত্তিক চাকরি", "الوظائف حسب الوكالة")}</h3>
              <ul className="countryBreakdown">
                {agencies.map((agency) => (
                  <li key={agency.name}>
                    <Link to={marketPath("/jobs", new URLSearchParams({ ...Object.fromEntries(query), agency: agency.name }))}>
                      <bdi>{agency.name}</bdi> <strong>{agency.count}</strong>
                    </Link>
                    {agency.id && <Link to={marketPath("/directory/" + agency.id, query)}>{label("Public organization profile")}</Link>}
                  </li>
                ))}
              </ul>
            </section>
          )}
          {tab === "work" && (rows.length ? (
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
          ))}
          {tab === "agencies" && agencies.length === 0 && <p>{t("No published agency openings match this selection.", "এই নির্বাচনে এজেন্সির প্রকাশিত চাকরি নেই।", "لا توجد وظائف منشورة لوكالات تطابق هذا الاختيار.")}</p>}
          </>}
          {tab === "preparation" && (
            <section className="workPermitNotes">
              <h2>{t("Before you start", "শুরু করার আগে", "قبل البدء")}</h2>
              <ol>
                <li>{t("Read the duties and keep a copy of the written employment terms.", "দায়িত্ব পড়ুন ও লিখিত কর্মশর্তের একটি কপি রাখুন।", "اقرأ المهام واحتفظ بنسخة من شروط العمل المكتوبة.")}</li>
                <li>{t("Check the agency and its licence before submitting documents.", "নথি দেওয়ার আগে এজেন্সি ও লাইসেন্স যাচাই করুন।", "تحقق من الوكالة وترخيصها قبل تقديم المستندات.")}</li>
                <li>{t("Confirm costs and which documents apply to your case.", "আপনার কেসের খরচ ও প্রযোজ্য নথি নিশ্চিত করুন।", "تأكد من التكاليف والمستندات المطلوبة لحالتك.")}</li>
              </ol>
              <Link to="/directory?view=licences">{label("RL licence verification")}</Link>
            </section>
          )}
          {tab === "faq" && (
            <section className="workPermitNotes">
              <h2>{t("Common questions", "সাধারণ প্রশ্ন", "الأسئلة الشائعة")}</h2>
              <details><summary>{t("Where do I find current vacancies?", "চলতি চাকরি কোথায় দেখব?", "أين أجد الوظائف الحالية؟")}</summary>
                <p>{t("Open the filtered jobs list to see vacancies published for this destination.", "এই গন্তব্যের প্রকাশিত বিজ্ঞপ্তি দেখতে ফিল্টার করা চাকরির তালিকা খুলুন।", "افتح قائمة الوظائف المصفاة لرؤية الوظائف المنشورة لهذه الوجهة.")}</p>
                <Link to={marketPath("/jobs", query)}>{label("Search openings")}</Link></details>
              <details><summary>{t("Where can I check an agency’s licence?", "এজেন্সির লাইসেন্স কোথায় যাচাই করব?", "أين أتحقق من ترخيص الوكالة؟")}</summary>
                <p><Link to="/directory?view=licences">{label("RL licence verification")}</Link></p></details>
            </section>
          )}
          <div className="actions">
            <Link className="button" to={marketPath("/jobs", query)}>
              {tab === "faq" ? t("Browse country vacancies", "দেশের চাকরি দেখুন", "تصفح وظائف البلد") : label("Search openings")}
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
            <Link to={marketPath("/directory", query)}>{label("Find an agency")}</Link>
          </div>
        </>
      ) : (
        <>
          <h1>{label(title)}</h1>
          <Form method="get" className="directoryFilter" key={name}>
            {[...query].map(([key, value]) => <input type="hidden" name={key} value={value} key={key} />)}
            <label>{kind === "countries" ? t("Find a country", "দেশ খুঁজুন", "ابحث عن بلد") : t("Find a profession", "পেশা খুঁজুন", "ابحث عن مهنة")}
              <input name="name" type="search" maxLength={100} defaultValue={name} />
            </label>
            <button className="button">{t("Search", "খুঁজুন", "بحث")}</button>
          </Form>
          <PhotoDirectory kind={kind} query={name} filters={query} />
        </>
      )}
    </section>
  );
}
