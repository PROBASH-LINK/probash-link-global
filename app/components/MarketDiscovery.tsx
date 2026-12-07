import { Form, Link } from "react-router";
import { destinations, professions } from "../config/discovery";

import { useLabel, useText } from "./Language";
export function MarketSearch({
  params = new URLSearchParams(),
  action = "/jobs",
}: {
  params?: URLSearchParams;
  action?: string;
}) {
  const t = useText();
  const label = useLabel();
  return (
    <Form
      method="get"
      action={action}
      className="marketSearch"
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
        </>
      )}
      <button className="button">
        {t("Find openings", "চাকরি দেখুন", "عرض الوظائف")}
      </button>
    </Form>
  );
}
export function PhotoDirectory({
  kind,
}: {
  kind: "countries" | "professions";
}) {
  const label = useLabel();
  const items = kind === "countries" ? destinations : professions;
  return (
    <div className="photoDirectory">
      {items.map((x) => (
        <Link className="photoTile" to={"/" + kind + "/" + x.id} key={x.id}>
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
