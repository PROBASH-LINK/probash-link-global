import { useLabel } from "../../components/Language";
import {
  Form,
  useLoaderData,
  useSearchParams,
  Link,
  useActionData,
  data,
  redirect,
  type LoaderFunctionArgs,
  type ActionFunctionArgs,
} from "react-router";
import { catalog, member, posted } from "../../.server/platform";
import { destinations, marketFilters, marketPath, publishedWorkImage, workTopics } from "../../config/discovery";
import { applicationInput } from "../../core/validation/forms";
export async function loader({ request, params }: LoaderFunctionArgs) {
  const kind = new URL(request.url).pathname.startsWith("/jobs/")
    ? "jobs"
    : "careers";
  const source = params.id?.match(/^info-([a-z-]+)~[a-z]+$/);
  if (kind === "jobs" && source) {
    const topic = workTopics.find(({ id }) => source[1].endsWith("-" + id));
    const country = topic && destinations.find(({ id }) => source[1] === id + "-" + topic.id);
    if (topic && country) {
      const selection = new URLSearchParams({ country: country.id });
      const tab = new URL(request.url).searchParams.get("tab");
      if (tab === "preparation" || tab === "next") selection.set("tab", tab);
      throw redirect("/work-permits/" + topic.id + "?" + selection);
    }
  }
  const { listings, organizations } = await catalog(request);
  const listing = listings.find(
    (x) => x.id === params.id && x.kind === kind,
  );
  if (!listing) throw new Response(null, { status: 404 });
  const profiles = organizations.filter((organization) => organization.name === listing.organization);
  return { ...listing, agencyId: profiles.length === 1 ? profiles[0].id : undefined, image: publishedWorkImage(listing) };
}
export async function action(args: ActionFunctionArgs) {
  const { request, params } = args;
  const form = await posted(request);
  const { client, headers } = await member(request);
  const input = applicationInput.safeParse({
    id: params.id,
    statement: form.statement,
  });
  if (!input.success)
    return data(
      { error: "Enter a statement of 10 to 3,000 characters." },
      { status: 400, headers },
    );
  const listing = await loader(args);
  const result = await client.rpc("global_apply", {
    listing: listing.id,
    motivation: input.data.statement,
  });
  if (result.error)
    return data(
      { error: "Application could not be saved." },
      { status: 409, headers },
    );
  return redirect("/track", { headers });
}
export default function Opportunity() {
  const label = useLabel();
  const x = useLoaderData<typeof loader>();
  const [search] = useSearchParams();
  const result = useActionData<typeof action>();
  const filters = marketFilters(search);
  return (
    <section className="wrap page narrow">
      <p className="eyebrow">
        {x.kind === "jobs" ? label("Overseas opportunity") : label("Corporate opportunity")}
      </p>
      <Link className="back" to={marketPath("/" + x.kind, filters)}>{label("← Back to results")}</Link>
      <div className="opportunityHeading">
        <h1>{x.title}</h1>
        <p>{x.agencyId ? <Link to={marketPath("/directory/" + x.agencyId, filters)}><bdi>{x.organization}</bdi></Link> : <bdi>{x.organization}</bdi>} · <bdi>{x.location}</bdi></p>
        {x.image && <img className="serviceCover" src={"/images/" + x.image + ".webp"} alt="" />}
      </div>
      <p className="lead">{x.summary}</p>
      <Form method="post">
        <label>{label("Application statement")}<textarea name="statement" minLength={10} maxLength={3000} required />
        </label>
        <p>{label("A verified account is required. Use synthetic information in this preview.")}</p>
        {result && <p role="alert">{label(result.error)}</p>}
        <button className="button">{label("Submit application")}</button>
      </Form>
    </section>
  );
}
