import { Link } from "react-router";
import { services } from "../../config/services";
export const meta = () => [{ title: "Service directory | PROBASH LINK" }];
export default function Services() {
  return (
    <section className="wrap page">
      <p className="eyebrow">PROBASH LINK</p>
      <h1>Service directory</h1>
      <div className="cards">
        {services.map((s) => (
          <Link key={s.slug} className="card" to={"/" + s.slug}>
            <small>{s.section}</small>
            <h2>{s.name}</h2>
            <p>{s.description}</p>
            <b>View service →</b>
          </Link>
        ))}
      </div>
    </section>
  );
}
