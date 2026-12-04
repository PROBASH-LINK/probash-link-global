import { useEffect } from "react";
import { Link } from "react-router";
import { services } from "../../config/services";
export const meta = () => [
  { title: "PROBASH LINK GLOBAL | Recruitment, travel & business" },
  {
    name: "description",
    content:
      "Explore overseas opportunities, corporate careers, travel services and business partnerships with PROBASH LINK.",
  },
];
export default function Home() {
  useEffect(() => {
    function handleInvite() {
      const fragment = new URLSearchParams(window.location.hash.slice(1));
      const expired = fragment.get("error_code") === "otp_expired";
      if (!expired && fragment.get("type") !== "invite") return;

      // Remove provider credentials from history before starting a fresh email sign-in.
      window.history.replaceState(null, "", window.location.pathname);
      window.location.replace(expired ? "/login?reason=invite_expired" : "/login?reason=invite");
    }
    window.addEventListener("hashchange", handleInvite);
    handleInvite();
    return () => window.removeEventListener("hashchange", handleInvite);
  }, []);
  return (
    <>
      <section className="hero">
        <picture>
          <source
            media="(max-width:640px)"
            srcSet="/images/hero-main-mobile.webp"
          />
          <img
            src="/images/hero-main-desktop.webp"
            alt=""
            fetchPriority="high"
          />
        </picture>
        <div className="wrap heroText">
          <p className="eyebrow">
            <i />
            International recruitment & travel
          </p>
          <h1>
            Your next chapter
            <br />
            starts <em>abroad.</em>
          </h1>
          <p className="intro">
            Explore overseas opportunities, plan your journey and stay in touch
            with the people handling your application.
          </p>
          <div className="actions">
            <Link to="/jobs" className="button">
              Explore overseas jobs <span>↗</span>
            </Link>
            <Link className="glass" to="/track">
              Track application →
            </Link>
          </div>
        </div>
      </section>
      <section className="wrap section">
        <div className="heading">
          <div>
            <p className="eyebrow">Service directory</p>
            <h2>How can we help?</h2>
          </div>
          <Link to="/services">All services →</Link>
        </div>
        <div className="cards">
          {services.slice(0, 3).map((s, i) => (
            <Link className="card" to={"/" + s.slug} key={s.slug}>
              <span className="icon" aria-hidden="true">
                {["◎", "✈", "⌁"][i]}
              </span>
              <h3>{s.name} ↗</h3>
              <p>{s.description}</p>
            </Link>
          ))}
        </div>
      </section>
      <section className="band">
        <div className="wrap section">
          <p className="eyebrow">Applicant guide</p>
          <h2>From an opening to an application</h2>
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
          <Link to="/apply">Choose an application →</Link>
        </div>
      </section>
    </>
  );
}
