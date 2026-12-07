import { useEffect } from "react";
import { Link, useLoaderData, type LoaderFunctionArgs } from "react-router";
import { services } from "../../config/services";
import { CinematicHero } from "../../components/CinematicHero";
import { MarketSearch, PhotoDirectory, WorkTopics } from "../../components/MarketDiscovery";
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
import { useLabel, useText } from "../../components/Language";
export default function Home() {
  const label = useLabel();
  const t = useText();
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
      <section className="wrap finder" aria-labelledby="market-search">
        <div className="heading">
          <h2 id="market-search">{t("Start your search", "আপনার খোঁজ শুরু করুন", "ابدأ البحث")}</h2>
          <Link to="/how-it-works">{t("See the process", "প্রক্রিয়া জানুন", "تعرّف على الخطوات")}</Link>
        </div>
        <MarketSearch agencies={catalogue?.listings.filter((row) => row.kind === "jobs").map((row) => row.organization)} />
        <WorkTopics />
      </section>
      <section className="wrap section">
        <div className="heading">
          <div>
            <p className="eyebrow">{label("Service directory")}</p>
            <h2>{label("How can we help?")}</h2>
          </div>
          <Link to="/services">{label("All services →")}</Link>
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
          <Link to="/countries">{label("All countries →")}</Link>
        </div>
        <PhotoDirectory kind="countries" featured />
      </section>
      <section className="wrap section">
        <div className="heading">
          <h2>{label("Work & skills")}</h2>
          <Link to="/professions">{label("All professions →")}</Link>
        </div>
        <WorkTopics featured />
      </section>
      <section className="wrap section">
        <div className="heading">
          <h2>{label("Published opportunities")}</h2>
          <Link to="/jobs">{label("Overseas openings →")}</Link>
        </div>
        {catalogue ? (
          <>
            <p>
              {catalogue.listings.filter((x) => x.kind === "jobs").length}{" "}
              {label("overseas listings ·")} {catalogue.organizations.length} {label("directory profiles")}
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
            {!catalogue.listings.length && <p>{label("No published openings.")}</p>}
          </>
        ) : (
          <p role="status">{label("The catalogue is temporarily unavailable.")}</p>
        )}
      </section>
      {Boolean(catalogue?.organizations.length) && <section className="wrap section" aria-labelledby="agency-feature">
        <div className="heading">
          <h2 id="agency-feature">{t("Agency profiles", "সহযোগী এজেন্সির পরিচয়", "ملفات الوكالات")}</h2>
          <Link to="/directory">{label("Find an agency")}</Link>
        </div>
        <div className="cards">
          {catalogue?.organizations.slice(0, 5).map((agency) => (
            <Link className="card" to={"/directory/" + agency.id} key={agency.id}>
              <h3><bdi>{agency.name}</bdi></h3>
              <span>{label("Public organization profile")} ↗</span>
            </Link>
          ))}
        </div>
      </section>}
      <section className="wrap section">
        <div className="heading">
          <h2>{label("Medical & departure")}</h2>
          <Link to="/track/cases">{label("My employment cases →")}</Link>
        </div>
        <div className="cards">
          <Link className="card" to="/recruitment/activation">
            <h3>{label("Medical payment and activation")}</h3>
            <p>{label("Review your assigned file and payment evidence in the secure workspace.")}</p>
          </Link>
          <Link className="card" to="/track/cases">
            <h3>{label("Appointment and clearance")}</h3>
            <p>{label("Follow medical, visa and departure milestones on your case.")}</p>
          </Link>
          <Link className="card" to="/support">
            <h3>{label("Ask for assistance")}</h3>
            <p>{label("Request help with a missing appointment or case document.")}</p>
          </Link>
        </div>
      </section>
      <section className="band">
        <div className="wrap section">
          <p className="eyebrow">{label("Applicant guide")}</p>
          <h2>{label("From an opening to an application")}</h2>
          <ol className="steps">
            <li>
              <b>{label("Find an opportunity")}</b>
              <p>{label("Read the published role and responsible organization.")}</p>
            </li>
            <li>
              <b>{label("Apply securely")}</b>
              <p>{label("Sign in with a verified account to submit your application.")}</p>
            </li>
            <li>
              <b>{label("Follow your progress")}</b>
              <p>{label("Use the tracking workspace to see your own submissions.")}</p>
            </li>
          </ol>
          <div className="actions">
            <Link to="/apply">{label("Choose an application →")}</Link>
            <Link to="/directory">{label("Find an agency")}</Link>
            <Link to="/verify">{label("Check documents and receipts")}</Link>
            <Link to="/contact">{label("Contact support")}</Link>
          </div>
        </div>
      </section>
      <section className="wrap section">
        <div className="heading">
          <h2>{label("Before you commit")}</h2>
          <Link to="/support">{label("Support centre →")}</Link>
        </div>
        <div className="cards">
          <Link className="card" to="/directory">
            <h3>{label("Check the agency")}</h3>
            <p>{label("Find the organization responsible for the published opening.")}</p>
          </Link>
          <Link className="card" to="/verify">
            <h3>{label("Check your documents")}</h3>
            <p>{label("Compare a file checksum or look up a recorded receipt through your account.")}</p>
          </Link>
          <Link className="card" to="/complaints">
            <h3>{label("Raise a concern")}</h3>
            <p>{label("Submit a confidential complaint and keep its reference.")}</p>
          </Link>
        </div>
      </section>
      <section className="wrap section marketTrust" aria-labelledby="public-terms-title">
        <div>
          <h2 id="public-terms-title">{t("Clarity before commitment", "পরিচয়, শর্ত ও তথ্য যাচাই করুন", "الوضوح قبل الالتزام")}</h2>
          <p>{label("Review the agency, written terms and total cost before you apply or pay.")}</p>
        </div>
        <div className="marketTrustLinks">
          <Link to="/terms">{label("Service terms")} ↗</Link>
          <Link to="/privacy">{label("Privacy")} ↗</Link>
          <Link to="/support">{label("Support")} ↗</Link>
        </div>
      </section>
    </>
  );
}
