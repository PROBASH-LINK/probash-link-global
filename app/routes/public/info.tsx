import { Link, redirect, useLoaderData, type LoaderFunctionArgs } from "react-router";
import { pages, services } from "../../config/services";
import { destinations, serviceImages } from "../../config/discovery";
export function loader({ params, request }: LoaderFunctionArgs) {
  const paramsInUrl = new URL(request.url).searchParams;
  const country = destinations.find((d) => d.id === paramsInUrl.get("country"));
  const query = country ? "?country=" + country.id : "";
  const key = params.page ?? "";
  if (key === "help") return redirect("/support");
  if (key === "agency-join") return redirect("/organizations/register");
  if (key === "privacy-policy") return redirect("/privacy");
  if (key === "apply") {
    if (paramsInUrl.get("intent") === "status") return redirect("/track");
    const interest = paramsInUrl.get("interest");
    const preferred = services.find((service) => service.slug === (interest === "mobility" ? "ticketing" : interest));
    if (preferred) return redirect("/" + preferred.slug + query);
  }
  const service = services.find((s) => s.slug === key);
  if (service)
    return {
      image: serviceImages[service.slug],
      title: service.name,
      intro: service.description,
      links: [
        [
          service.slug === "recruitment" ? "Browse opportunities" : "Continue",
          service.to +
            (service.slug === "travel" ||
            service.slug === "ticketing" ||
            service.slug === "recruitment"
              ? query
              : ""),
        ],
      ],
    };
  if (key === "work-permits" && country)
    return {
      ...pages[key],
      destination: country.name,
      links: [
        ["Browse openings in", "/jobs" + query],
        ["My employment cases", "/track/cases"],
      ],
    };
  if (Object.hasOwn(pages, key)) return pages[key];
  throw new Response(null, { status: 404 });
}
export const meta = ({ data }: { data?: { title: string } }) => [
  { title: (data?.title ?? "Page") + " | PROBASH LINK" },
];
import { useLabel } from "../../components/Language";
export default function Info() {
  const label = useLabel();
  const p = useLoaderData<typeof loader>();
  return (
    <section className="wrap page narrow">
      <Link className="back" to="/services">{label("← Service directory")}</Link>
      {"image" in p && typeof p.image === "string" && (
        <img
          className="serviceCover"
          src={"/images/" + p.image + ".webp"}
          alt=""
        />
      )}
      <h1>{label(p.title)}</h1>
      <p className="lead">{label(p.intro)}</p>
      <div className="linklist">
        {p.links.map(([name, to]) => (
          <Link to={to} key={to}>
            {label(name)}{name === "Browse openings in" && "destination" in p && typeof p.destination === "string" ? " " + label(p.destination) : ""} →
          </Link>
        ))}
      </div>
    </section>
  );
}
