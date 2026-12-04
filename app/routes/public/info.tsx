import { Link, useLoaderData, type LoaderFunctionArgs } from "react-router";
import { pages, services } from "../../config/services";
export function loader({ params }: LoaderFunctionArgs) {
  const key = params.page ?? "";
  const service = services.find((s) => s.slug === key);
  if (service)
    return {
      title: service.name,
      intro: service.description,
      links: [
        [
          service.slug === "recruitment" ? "Browse opportunities" : "Continue",
          service.to,
        ],
      ],
    };
  if (Object.hasOwn(pages, key)) return pages[key];
  throw new Response(null, { status: 404 });
}
export const meta = ({ data }: { data?: { title: string } }) => [
  { title: (data?.title ?? "Page") + " | PROBASH LINK" },
];
export default function Info() {
  const p = useLoaderData<typeof loader>();
  return (
    <section className="wrap page narrow">
      <Link className="back" to="/services">
        ← Service directory
      </Link>
      <h1>{p.title}</h1>
      <p className="lead">{p.intro}</p>
      <div className="linklist">
        {p.links.map(([label, to]) => (
          <Link to={to} key={to}>
            {label} →
          </Link>
        ))}
      </div>
    </section>
  );
}
