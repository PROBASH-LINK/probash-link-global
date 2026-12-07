import { Link, useSearchParams } from "react-router";
import { services } from "../../config/services";
import { marketFilters, marketPath, serviceImages } from "../../config/discovery";
export const meta = () => [{ title: "Service directory | PROBASH LINK" }];
import { useLabel } from "../../components/Language";
export default function Services() {
  const label = useLabel();
  const [search] = useSearchParams();
  const filters = marketFilters(search);
  return (
    <section className="wrap page">
      <p className="eyebrow">PROBASH LINK</p>
      <h1>{label("Service directory")}</h1>
      <div className="cards">
        {services.map((s) => (
          <Link key={s.slug} className="card" to={marketPath("/" + s.slug, filters)}>
            {serviceImages[s.slug] && (
              <img
                className="serviceArt"
                loading="lazy"
                src={"/images/" + serviceImages[s.slug] + ".webp"}
                alt=""
              />
            )}
            <small>{label(s.section)}</small>
            <h2>{label(s.name)}</h2>
            <p>{label(s.description)}</p>
            <b>{label("View service →")}</b>
          </Link>
        ))}
      </div>
    </section>
  );
}
