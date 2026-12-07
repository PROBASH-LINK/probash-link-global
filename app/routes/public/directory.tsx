import { Form, Link, useSearchParams } from "react-router";
import { useLoaderData, type LoaderFunctionArgs } from "react-router";
import { marketFilters, marketPath, publishedMatches } from "../../config/discovery";
import { catalog, oepRegistry } from "../../.server/platform";
import { useLabel, useText } from "../../components/Language";
export async function loader({ request }: LoaderFunctionArgs) {
  const params = new URL(request.url).searchParams;
  if (params.get("view") !== "licences") {
    const catalogue = await catalog(request);
    const context = marketFilters(params);
    context.delete("q");
    const scoped = ["country", "work", "profession"].some((field) => context.has(field));
    const names = scoped ? new Set(publishedMatches(catalogue.listings.filter((row) => row.kind === "jobs"), context).map((row) => row.organization)) : null;
    const published = names ? catalogue.organizations.filter((organization) =>
      names.has(organization.name) && catalogue.organizations.filter((row) => row.name === organization.name).length === 1
    ) : catalogue.organizations;
    return { published, registryView: null };
  }
  const filters = {
    query: (params.get("q") ?? "").trim().slice(0, 180),
    status_filter: (params.get("status") ?? "").slice(0, 80),
    validity: ["current", "past", "unknown"].find((value) => value === params.get("validity")) ?? "",
    page: Math.max(1, Math.min(400, Number.parseInt(params.get("page") ?? "1", 10) || 1)),
  };
  return { published: [], registryView: { filters, data: await oepRegistry(request, filters) } };
}
export default function Directory() {
  const label = useLabel();
  const { published, registryView } = useLoaderData<typeof loader>();
  const [params] = useSearchParams();
  const term = params.get("q") ?? "";
  const context = marketFilters(params);
  context.delete("q");
  const rows = published.filter((o) =>
    o.name.toLocaleLowerCase().includes(term.trim().toLocaleLowerCase()),
  );
  return (
    <section className="wrap page">
      <p className="eyebrow">{label("Organizations")}</p>
      <h1>{label("Agency directory")}</h1>
      <DirectoryViews registry={Boolean(registryView)} />
      {registryView ? <LicenceRegistry view={registryView} /> : <>
      <Link to="/organizations/register">{label("Register an organization →")}</Link>
      <p>{label("Organizations with a published directory profile appear here.")}</p>
      <Form method="get" className="directoryFilter" key={term + context.toString()}>
        {[...context].map(([key, value]) => <input key={key} type="hidden" name={key} value={value} />)}
        <label>{label("Agency name")}<input name="q" type="search" defaultValue={term} />
        </label>
        <button className="button">{label("Search agencies")}</button>
      </Form>
      <ul className="linklist">
        {rows.map((x) => (
          <li key={x.id}>
            <Link to={marketPath("/directory/" + x.id, context)}>{x.name} →</Link>
          </li>
        ))}
      </ul>
      {!rows.length && (
        <p>
          {term ? label("No matching published profiles.") : label("No published profiles.")}
        </p>
      )}
      </>}
    </section>
  );
}


function DirectoryViews({ registry }: { registry: boolean }) {
  const t = useText();
  return (
    <nav className="registryViews" aria-label={t("Agency directory views", "এজেন্সি তালিকার ধরন", "طرق عرض الوكالات")}>
      <Link to="/directory" aria-current={!registry ? "page" : undefined}>{t("GLOBAL profiles", "GLOBAL প্রোফাইল", "ملفات GLOBAL")}</Link>
      <Link to="/directory?view=licences" aria-current={registry ? "page" : undefined}>{t("RL licence verification", "RL লাইসেন্স যাচাই", "التحقق من ترخيص RL")}</Link>
    </nav>
  );
}

function LicenceRegistry({ view }: { view: NonNullable<Awaited<ReturnType<typeof loader>>["registryView"]> }) {
  const t = useText();
  const { filters, data } = view;
  const retrieved = data?.retrievedAt;
  const asOf = retrieved ? new Date(retrieved) : null;
  const stale = asOf && Date.now() - asOf.getTime() > 36 * 60 * 60 * 1000;
  const statuses = (value: string) => {
    switch (value.trim().toLowerCase()) {
      case "active": return t("Active", "সক্রিয়", "ساري");
      case "expired": return t("Expired", "মেয়াদোত্তীর্ণ", "منتهي");
      case "cancelled": return t("Cancelled", "বাতিল", "ملغى");
      case "suspended": return t("Suspended", "স্থগিত", "موقوف");
      default: return value;
    }
  };
  const pageUrl = (page: number) => "?" + new URLSearchParams({
    view: "licences", q: filters.query, status: filters.status_filter, validity: filters.validity, page: String(page),
  });
  return (
    <section className="licenceRegistry" aria-labelledby="oep-heading">
      <h2 id="oep-heading">{t("National Recruiting Agency Registry", "জাতীয় রিক্রুটিং এজেন্সি রেজিস্ট্রি", "السجل الوطني لوكالات التوظيف")}</h2>
      <p>{t(
        "OEP licence listings are independent of GLOBAL membership and partnerships.",
        "OEP লাইসেন্স তালিকা GLOBAL-এর সদস্যপদ ও অংশীদারত্ব থেকে স্বতন্ত্র।",
        "قوائم تراخيص OEP مستقلة عن عضوية GLOBAL وشراكاتها.",
      )} <a href="https://www.oep.gov.bd/agencies" target="_blank" rel="noopener noreferrer">{t("Verify on the official OEP website", "সরকারি OEP সাইটে যাচাই করুন", "تحقّق على موقع OEP الرسمي")}</a></p>
      <p role="status">
        {asOf ? <>{t("Last synchronized", "শেষ সমন্বয়", "آخر مزامنة")} <time dateTime={asOf.toISOString()}>{asOf.toISOString().slice(0, 16).replace("T", " ")} UTC</time> · {data?.recordCount ?? 0}
          {stale && " · " + t("Older snapshot. Check OEP for current status.", "পুরোনো তথ্য। বর্তমান অবস্থা OEP-তে যাচাই করুন।", "لقطة قديمة. راجع OEP للحالة الحالية.")}
        </> : t("A verified local snapshot is not available. Check OEP for current records.", "যাচাইকৃত স্থানীয় কপি এখনও পাওয়া যায়নি। বর্তমান তথ্য OEP-তে দেখুন।", "لا تتوفر لقطة محلية موثقة. راجع OEP للسجلات الحالية.")}
      </p>
      <Form method="get" className="directoryFilter registryFilter" key={JSON.stringify(filters)}>
        <input type="hidden" name="view" value="licences" />
        <label>{t("RL number or agency name", "RL নম্বর বা এজেন্সির নাম", "رقم RL أو اسم الوكالة")}
          <input type="search" name="q" defaultValue={filters.query} maxLength={180} />
        </label>
        <label>{t("Licence status", "লাইসেন্সের অবস্থা", "حالة الترخيص")}
          <select name="status" defaultValue={filters.status_filter}>
            <option value="">{t("All statuses", "সব অবস্থা", "جميع الحالات")}</option>
            {Array.from(new Set([...(data?.statuses ?? []), ...(["Active", "Expired", "Cancelled", "Suspended"]), filters.status_filter])).filter(Boolean).map((status) => <option key={status} value={status}>{statuses(status)}</option>)}
          </select>
        </label>
        <label>{t("Validity date", "মেয়াদের তারিখ", "تاريخ الصلاحية")}
          <select name="validity" defaultValue={filters.validity}>
            <option value="">{t("All dates", "সব তারিখ", "جميع التواريخ")}</option>
            <option value="current">{t("Today or later", "আজ বা পরে", "اليوم أو بعده")}</option>
            <option value="past">{t("Past date", "অতীতের তারিখ", "تاريخ سابق")}</option>
            <option value="unknown">{t("Date not published", "তারিখ প্রকাশিত হয়নি", "تاريخ غير منشور")}</option>
          </select>
        </label>
        <button className="button">{t("Search licences", "লাইসেন্স খুঁজুন", "ابحث عن التراخيص")}</button>
      </Form>
      {data?.rows.length ? (
        <ul className="registryResults">
          {data.rows.map((row) => (
            <li className="card" key={row.rl}>
              <h3><bdi>{row.name}</bdi></h3>
              <dl>
                <div><dt>{t("RL number", "RL নম্বর", "رقم RL")}</dt><dd><bdi>{row.rl}</bdi></dd></div>
                <div><dt>{t("Licence status", "লাইসেন্সের অবস্থা", "حالة الترخيص")}</dt><dd>{statuses(row.status)}</dd></div>
                {row.validityText && <div><dt>{t("Validity date", "মেয়াদের তারিখ", "تاريخ الصلاحية")}</dt><dd><bdi>{row.validityText}</bdi></dd></div>}
                {row.address && <div><dt>{t("Office address", "অফিসের ঠিকানা", "عنوان المكتب")}</dt><dd><bdi>{row.address}</bdi></dd></div>}
                {row.phone && <div><dt>{t("Published office phone", "প্রকাশিত অফিস ফোন", "هاتف المكتب المنشور")}</dt><dd><bdi>{row.phone}</bdi></dd></div>}
              </dl>
            </li>
          ))}
        </ul>
      ) : retrieved && <p>{t("No matching licences on this page.", "এই পাতায় মিলে এমন লাইসেন্স নেই।", "لا توجد تراخيص مطابقة في هذه الصفحة.")}</p>}
      {retrieved && (filters.page > 1 || (data?.total ?? 0) > 25) && (
        <nav className="registryViews" aria-label={t("Licence result pages", "লাইসেন্সের ফলাফলের পাতা", "صفحات نتائج التراخيص")}>
          {filters.page > 1 && <Link to={pageUrl(filters.page - 1)}>{t("Previous", "আগের পাতা", "السابق")}</Link>}
          <span>{t("Page", "পাতা", "صفحة")} {filters.page}</span>
          {filters.page * 25 < (data?.total ?? 0) && <Link to={pageUrl(filters.page + 1)}>{t("Next", "পরের পাতা", "التالي")}</Link>}
        </nav>
      )}
    </section>
  );
}
