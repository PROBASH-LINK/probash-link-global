import type { ReactNode } from "react";
import { Link } from "react-router";
import { labels, type Locale } from "../config/presentation";
import { officialFacebookUrl } from "../config/public-channels";
import { services } from "../config/services";
import { useLabel } from "./Language";

type FooterProps = {
  brand?: string | null;
  logo: ReactNode;
  lang: Locale;
  whatsapp?: string | null;
  year: number;
};

export function PublicFooter({ brand, logo, lang, whatsapp, year }: FooterProps) {
  const text = useLabel();
  const l = labels[lang];
  const explore = [
    [l[8], "/countries"],
    [l[1], "/jobs"],
    [l[9], "/professions"],
    [l[2], "/careers"],
    [l[10], "/directory"],
    [text("RL licence verification"), "/directory?view=licences"],
    [text("Register an organization"), "/organizations/register"],
  ];
  const serviceLinks = [
    [text("Service directory"), "/services"],
    ...services.map(({ name, slug }) => [text(name), "/" + slug]),
    [l[11], "/work-permits"],
    [text("Subscriptions"), "/subscriptions"],
  ];
  const support = [
    [text("How it works"), "/how-it-works"],
    [l[4], "/support"],
    [l[12], "/track"],
    [text("Apply now"), "/apply"],
    [l[13], "/verify"],
    [text("Complaints"), "/complaints"],
    [l[6], "/login"],
  ];
  const policies = [
    [text("About"), "/about"],
    [text("Privacy"), "/privacy"],
    [text("Service terms"), "/terms"],
  ];
  return (
    <footer className="marketFooter">
      <div className="footerContent">
        <section className="footerIdentity">
          {logo}
          <p>{text("Compare destinations and work information. Get to know the agencies before taking your next step.")}</p>
          {!brand && <div className="socialLinks">
            <a href={officialFacebookUrl} target="_blank" rel="noopener noreferrer">Facebook</a>
            {whatsapp && <a href={whatsapp} target="_blank" rel="noopener noreferrer">WhatsApp</a>}
          </div>}
        </section>
        <FooterLinks title={l[5]} links={explore} />
        <FooterLinks title={l[0]} links={serviceLinks} />
        <section className="footerHelp">
          <h2>{l[4]}</h2>
          <Link to="/contact" className="footerContact">
            <span className="footerContactIcon" aria-hidden="true">
              <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
                <path d="M20 11.5a7.5 7.5 0 0 1-7.5 7.5H9l-4 2v-4a7.5 7.5 0 0 1 5.5-13h2a7.5 7.5 0 0 1 7.5 7.5Z" />
                <path d="M9 11.5h7m-7 3h4" />
              </svg>
            </span>
            <span><strong>{text("Contact information")}</strong><small>{text("Contact page and agency directory")}</small></span>
          </Link>
          <ul className="footerLinks">
            {support.map(([label, path]) => <li key={path}><Link to={path}>{label}</Link></li>)}
          </ul>
        </section>
      </div>
      <div className="footerLegal">
        <small>© {year} <bdi>PROBASH LINK GLOBAL</bdi></small>
        <nav aria-label={text("Support and policies")}>
          <ul className="footerLinks">
            {policies.map(([label, path]) => <li key={path}><Link to={path}>{label}</Link></li>)}
          </ul>
        </nav>
      </div>
    </footer>
  );
}

function FooterLinks({ title, links }: { title: string; links: string[][] }) {
  return (
    <section>
      <h2>{title}</h2>
      <ul className="footerLinks">
        {links.map(([label, path]) => <li key={path}><Link to={path}>{label}</Link></li>)}
      </ul>
    </section>
  );
}
