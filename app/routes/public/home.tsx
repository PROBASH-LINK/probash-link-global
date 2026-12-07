import { useEffect } from "react";
import { Link, useLoaderData, type LoaderFunctionArgs } from "react-router";
import { services } from "../../config/services";
import { CinematicHero } from "../../components/CinematicHero";
import { MarketSearch, PhotoDirectory } from "../../components/MarketDiscovery";
import { catalog } from "../../.server/platform";
import { serviceImages } from "../../config/discovery";
export async function loader({ request }: LoaderFunctionArgs) {
  try {
    return { catalogue: await catalog(request) };
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") throw error;
    return { catalogue: null };
  }
}
export const meta = () => [
  { title: "PROBASH LINK GLOBAL | Recruitment, travel & business" },
  {
    name: "description",
    content:
      "Explore overseas opportunities, corporate careers, travel services and business partnerships with PROBASH LINK.",
  },
];
import { useLabel } from "../../components/Language";
export default function Home() {
  const label = useLabel();
  const { catalogue } = useLoaderData<typeof loader>();
  useEffect(() => {
    function handleInvite() {
      const fragment = new URLSearchParams(window.location.hash.slice(1));
      const expired = fragment.get("error_code") === "otp_expired";
      if (!expired && fragment.get("type") !== "invite") return;

      // Remove provider credentials from history before starting a fresh email sign-in.
      window.history.replaceState(null, "", window.location.pathname);
      window.location.replace(
        expired ? "/login?reason=invite_expired" : "/login?reason=invite",
      );
    }
    window.addEventListener("hashchange", handleInvite);
    handleInvite();
    return () => window.removeEventListener("hashchange", handleInvite);
  }, []);
  return (
    <>
      <CinematicHero />
      <div className="wrap finder">
        <MarketSearch />
      </div>
      <section className="wrap section">
        <div className="heading">
          <div>
            <p className="eyebrow">{label("Service directory")}</p>
            <h2>{label("How can we help?")}</h2>
          </div>
          <Link to="/services">All services →</Link>
        </div>
        <div className="cards">
          {services.map((s, i) => (
            <Link className="card" to={"/" + s.slug} key={s.slug}>
              {serviceImages[s.slug] && (
                <img
                  className="serviceArt"
                  src={"/images/" + serviceImages[s.slug] + ".webp"}
                  loading="lazy"
                  alt=""
                />
              )}
              <span className="icon" aria-hidden="true">
                {["◎", "✈", "⌁", "◇", "✦", "⊙"][i]}
              </span>
              <h3>{label(s.name)} ↗</h3>
              <p>{label(s.description)}</p>
            </Link>
          ))}
        </div>
      </section>
      <section className="wrap section">
        <div className="heading">
          <h2>{label("Explore destinations")}</h2>
          <Link to="/countries">All countries →</Link>
        </div>
        <PhotoDirectory kind="countries" />
      </section>
      <section className="wrap section">
        <div className="heading">
          <h2>{label("Work & skills")}</h2>
          <Link to="/professions">All professions →</Link>
        </div>
        <PhotoDirectory kind="professions" />
      </section>
      <section className="wrap section">
        <div className="heading">
          <h2>{label("Published opportunities")}</h2>
          <Link to="/jobs">Overseas openings →</Link>
        </div>
        {catalogue ? (
          <>
            <p>
              Development catalogue ·{" "}
              {catalogue.listings.filter((x) => x.kind === "jobs").length}{" "}
              overseas listings · {catalogue.organizations.length} directory
              profiles
            </p>
            <div className="cards">
              {catalogue.listings.slice(0, 3).map((x) => (
                <Link
                  className="card"
                  to={"/" + x.kind + "/" + x.id}
                  key={x.id}
                >
                  <small>{x.location}</small>
                  <h3>{x.title}</h3>
                  <p>{x.organization}</p>
                </Link>
              ))}
            </div>
            {!catalogue.listings.length && <p>No published openings.</p>}
          </>
        ) : (
          <p role="status">The catalogue is temporarily unavailable.</p>
        )}
      </section>
      <section className="wrap section">
        <div className="heading">
          <h2>{label("Medical & departure")}</h2>
          <Link to="/track/cases">My employment cases →</Link>
        </div>
        <div className="cards">
          <Link className="card" to="/recruitment/activation">
            <h3>Medical payment and activation</h3>
            <p>
              Review your assigned file and payment evidence in the secure
              workspace.
            </p>
          </Link>
          <Link className="card" to="/track/cases">
            <h3>Appointment and clearance</h3>
            <p>Follow medical, visa and departure milestones on your case.</p>
          </Link>
          <Link className="card" to="/support">
            <h3>Ask for assistance</h3>
            <p>Request help with a missing appointment or case document.</p>
          </Link>
        </div>
      </section>
      <section className="band">
        <div className="wrap section">
          <p className="eyebrow">{label("Applicant guide")}</p>
          <h2>{label("From an opening to an application")}</h2>
          <ol className="steps">
            <li>
              <b>Find an opportunity</b>
              <p>Read the published role and responsible organization.</p>
            </li>
            <li>
              <b>Apply securely</b>
              <p>Sign in with a verified account to submit your application.</p>
            </li>
            <li>
              <b>Follow your progress</b>
              <p>Use the tracking workspace to see your own submissions.</p>
            </li>
          </ol>
          <div className="actions">
            <Link to="/apply">Choose an application →</Link>
            <Link to="/directory">Find an agency</Link>
            <Link to="/verify">Check documents and receipts</Link>
            <Link to="/contact">Contact support</Link>
          </div>
        </div>
      </section>
      <section className="wrap section">
        <div className="heading">
          <h2>{label("Before you commit")}</h2>
          <Link to="/support">Support centre →</Link>
        </div>
        <div className="cards">
          <Link className="card" to="/directory">
            <h3>Check the agency</h3>
            <p>Find the organization responsible for the published opening.</p>
          </Link>
          <Link className="card" to="/verify">
            <h3>Check your documents</h3>
            <p>
              Compare a file checksum or look up a recorded receipt through your
              account.
            </p>
          </Link>
          <Link className="card" to="/complaints">
            <h3>Raise a concern</h3>
            <p>Submit a confidential complaint and keep its reference.</p>
          </Link>
        </div>
      </section>
    </>
  );
}
