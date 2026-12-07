import { Form, Link } from "react-router";
import { destinations, originalCountryOrder, professions, workTopics } from "../config/discovery";

import { useLabel, useText } from "./Language";
export function MarketSearch({
  params = new URLSearchParams(),
  action = "/jobs",
  agencies = [],
  sortable = false,
}: {
  params?: URLSearchParams;
  action?: string;
  agencies?: string[];
  sortable?: boolean;
}) {
  const t = useText();
  const label = useLabel();
  return (
    <Form
      method="get"
      action={action}
      className={"marketSearch" + (sortable && action === "/jobs" ? " marketSearchSortable" : "")}
      key={params.toString()}
    >
      <label>
        {t("Search openings", "চাকরি খুঁজুন", "البحث عن وظائف")}
        <input
          type="search"
          name="q"
          defaultValue={params.get("q") ?? ""}
          placeholder={label("Role, location or agency")}
        />
      </label>
      {action === "/jobs" && (
        <>
          <label>
            {t("Destination", "গন্তব্য", "الوجهة")}
            <select name="country" defaultValue={params.get("country") ?? ""}>
              <option value="">{label("All destinations")}</option>
              {destinations.map((d) => (
                <option key={d.id} value={d.id}>
                  {label(d.name)}
                </option>
              ))}
            </select>
          </label>
          <label>
            {t("Profession", "পেশা", "المهنة")}
            <select
              name="profession"
              defaultValue={params.get("profession") ?? ""}
            >
              <option value="">{label("All professions")}</option>
              {professions.map((p) => (
                <option key={p.id} value={p.id}>
                  {label(p.name)}
                </option>
              ))}
            </select>
          </label>
          <label>
            {t("Type of work", "কাজের ধরন", "نوع العمل")}
            <select name="work" defaultValue={params.get("work") ?? ""}>
              <option value="">{t("All types", "সব ধরন", "كل الأنواع")}</option>
              {workTopics.map(({ id, title: [en, bn, ar] }) => (
                <option key={id} value={id}>{t(en, bn, ar)}</option>
              ))}
            </select>
          </label>
        </>
      )}
      <label>
        {t("Agency", "এজেন্সি", "الوكالة")}
        <select name="agency" defaultValue={params.get("agency") ?? ""}>
          <option value="">{t("All agencies", "সব এজেন্সি", "جميع الوكالات")}</option>
          {Array.from(new Set([...agencies, params.get("agency") ?? ""])).filter(Boolean).sort().map((name) => (
            <option key={name} value={name}>{name}</option>
          ))}
        </select>
      </label>
      {sortable && <label>
        {t("Sort results", "ফলাফল সাজান", "ترتيب النتائج")}
        <select name="sort" defaultValue={params.get("sort") ?? ""}>
          <option value="">{t("Relevance", "প্রাসঙ্গিকতা", "الصلة")}</option>
          <option value="name">{t("Title", "পদের নাম", "العنوان")}</option>
          <option value="country">{t("Location", "কর্মস্থল", "الموقع")}</option>
        </select>
      </label>}
      <button className="button">
        {t("Find openings", "চাকরি দেখুন", "عرض الوظائف")}
      </button>
    </Form>
  );
}
export function PhotoDirectory({
  kind, limit, featured = false, query = "", filters = new URLSearchParams(),
}: {
  kind: "countries" | "professions";
  limit?: number;
  featured?: boolean;
  query?: string;
  filters?: URLSearchParams;
}) {
  const label = useLabel();
  const items = kind === "countries"
    ? featured ? originalCountryOrder.flatMap((id) => destinations.filter((country) => country.id === id)) : destinations
    : professions;
  const term = query.trim().toLocaleLowerCase();
  const visible = items.filter((item) =>
    [label(item.name), item.name, item.id].some((name) => name.toLocaleLowerCase().includes(term)),
  );
  return (
    <div className="photoDirectory">
      {visible.slice(0, limit).map((x) => (
        <Link className="photoTile" to={{ pathname: "/" + kind + "/" + x.id, search: filters.toString() }} key={x.id}>
          <img
            loading="lazy"
            src={"/images/" + x.image + ".webp"}
            alt=""
            width="400"
            height="265"
          />
          <strong>
            {label(x.name)}
            <span aria-hidden="true">↗</span>
          </strong>
        </Link>
      ))}
    </div>
  );
}


export function WorkTopics({ params = new URLSearchParams(), featured = false, guides = false }: {
  params?: URLSearchParams;
  featured?: boolean;
  guides?: boolean;
}) {
  const t = useText();
  const photo = featured || guides;
  return (
    <div className={photo ? "photoDirectory" : "jobCategories"}>
      {(featured ? workTopics.slice(0, 3) : workTopics).map(({ id, image, title: [en, bn, ar] }) => {
        const next = new URLSearchParams(params);
        const active = next.get("work") === id;
        if (active || guides) next.delete("work");
        else next.set("work", id);
        return (
          <Link className={photo ? "photoTile" : undefined} to={{ pathname: guides ? "/work-permits/" + id : "/jobs", search: next.toString() }}
            key={id} aria-current={active || undefined}>
            {photo && <img loading="lazy" src={"/images/" + image + ".webp"} alt="" width="400" height="265" />}
            <strong>{t(en, bn, ar)}</strong>
          </Link>
        );
      })}
    </div>
  );
}
