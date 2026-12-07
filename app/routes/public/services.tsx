import { Link } from "react-router";
import { services } from "../../config/services";
import { serviceImages } from "../../config/discovery";
export const meta = () => [{ title: "Service directory | PROBASH LINK" }];
import { useLabel } from "../../components/Language";
export default function Services() {
  const label = useLabel();
  return (
    <section className="wrap page">
      <p className="eyebrow">PROBASH LINK</p>
      <h1>{label("Service directory")}</h1>
      <div className="cards">
        {services.map((s) => (
          <Link key={s.slug} className="card" to={"/" + s.slug}>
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
