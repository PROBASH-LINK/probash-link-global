import { useEffect, useRef, useState } from "react";
import {
  Links,
  Meta,
  Outlet,
  Scripts,
  ScrollRestoration,
  Link,
  NavLink,
  useNavigation,
  useLocation,
  useRouteError,
  useRouteLoaderData,
  type LoaderFunctionArgs,
  isRouteErrorResponse,
} from "react-router";
import "./styles/site.css";
import "./styles/aurora.css";
import { WorkspaceFrame } from "./components/WorkspaceFrame";
import { PublicFooter } from "./components/PublicFooter";
import { closeDisclosures, startPublicMenus, startPublicNavbarMotion } from "./components/public-navigation";
import { Language, translate } from "./components/Language";
import {
  preferences,
  labels,
  isWorkspaceRoute,
  type Locale,
  type Theme,
} from "./config/presentation";
import { officialFacebookUrl, officialWhatsAppNumber, officialWhatsAppUrl } from "./config/public-channels";
import { publicBrand } from "./.server/brand-domain";
import { services } from "./config/services";
export async function loader({ request }: LoaderFunctionArgs) {
  const brand = await publicBrand(request);
  const phone = !brand && officialWhatsAppNumber(process.env.PROBASHLINK_OFFICIAL_PHONE_ID, process.env.PROBASHLINK_OFFICIAL_DISPLAY_NUMBER);
  return {
    brand,
    whatsapp: phone ? officialWhatsAppUrl(phone) : null,
    copyrightYear: new Date().getUTCFullYear(),
    ...preferences(request.headers.get("Cookie") ?? ""),
  };
}
export const meta = () => [{ title: "PROBASH LINK GLOBAL" }];
export const links = () => [{ rel: "icon", href: "/logos/logo-symbol.png" }];
export function Layout({ children }: { children: React.ReactNode }) {
  const display = useRouteLoaderData<typeof loader>("root");
  return (
    <html
      lang={display?.lang ?? "en"}
      dir={display?.lang === "ar" ? "rtl" : "ltr"}
      data-theme={display?.theme ?? "auto"}
    >
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta name="theme-color" content="#0B1533" />
        <Meta />
        <Links />
      </head>
      <body>
        <a className="skip" href="#content">
          Skip to content
        </a>
        {children}
        <ScrollRestoration />
        <Scripts />
      </body>
    </html>
  );
}
const nav = [
  ["Home", "/"], ["Countries", "/countries"], ["Work", "/jobs"],
  ["Agencies", "/directory"], ["How it works", "/how-it-works"],
  ["Support", "/support"],
];
const marketSections: Record<string, string> = {
  jobs: "Overseas jobs",
  careers: "Careers",
  countries: "Country directory",
  professions: "Profession directory",
  directory: "Agency directory",
  "work-permits": "Work permits",
};

export function Brand() {
  const brand = useRouteLoaderData<typeof loader>("root")?.brand;
  if (!brand) return (
    <Link to="/" className="brand v1Wordmark" aria-label="PROBASH LINK GLOBAL">
      <img className="onLight" src="/logos/v1-horizontal-light.png" width="1003" height="240" alt="" />
      <img className="onDark" src="/logos/v1-horizontal-dark.png" width="1003" height="240" alt="" />
    </Link>
  );
  return (
    <Link to="/" className="brand">
      <img src="/logos/logo-symbol.png" width="44" height="44" alt="" />
      <span>
        {brand ?? "PROBASH LINK"}
        <small>{brand ? "PROBASH LINK GLOBAL" : "G L O B A L"}</small>
      </span>
    </Link>
  );
}
export default function App() {
  const [open, setOpen] = useState(false);
  const [preferencesReady, setPreferencesReady] = useState(false);
  useEffect(() => setPreferencesReady(true), []);
  const menuButton = useRef<HTMLButtonElement>(null);
  const navigation = useNavigation();
  const { pathname, search } = useLocation();
  const showContact = /^\/(?:$|(?:jobs|countries|directory|services|careers|professions|contact|how-it-works|support|apply)(?:\/|$))/.test(pathname);
  const display = useRouteLoaderData<typeof loader>("root");
  const [lang, setLang] = useState<Locale>(display?.lang ?? "en");
  const [theme, setTheme] = useState<Theme>(display?.theme ?? "auto");
  const l = labels[lang];
  const t = (label: string) => translate(label, lang);
  const header = useRef<HTMLElement>(null);
  const [section, detail] = pathname.split("/").slice(1);
  const marketSection = detail && Object.hasOwn(marketSections, section) ? marketSections[section] : null;
  const serviceDetail = services.some((service) => service.slug === section);
  const publicShell = !isWorkspaceRoute(pathname) &&
    !["auth", "organizations", "request", "complaints"].includes(section);
  const publicFooter = publicShell && display;

  useEffect(() => {
    if (!publicShell || !header.current) return;
    const stopMotion = startPublicNavbarMotion(header.current);
    const stopMenus = startPublicMenus(header.current, () => setOpen(false));
    return () => {
      stopMenus();
      stopMotion();
    };
  }, [publicShell]);

  function closeMenu() {
    closeDisclosures(header.current);
    setOpen(false);
  }
  function changeLang(value: Locale) {
    setLang(value);
    document.documentElement.lang = value;
    document.documentElement.dir = value === "ar" ? "rtl" : "ltr";
    document.cookie =
      "plg_lang=" + value + "; Path=/; SameSite=Lax; Max-Age=31536000";
  }
  function changeTheme(value: Theme) {
    setTheme(value);
    document.documentElement.dataset.theme = value;
    document.cookie =
      "plg_theme=" + value + "; Path=/; SameSite=Lax; Max-Age=31536000";
  }
  const exploreLinks = [
    [l[0], "/services"],
    [l[2], "/careers"],
    [l[3], "/partnership"],
    [l[8], "/countries"],
    [l[9], "/professions"],
    [l[10], "/directory"],
    [t("RL licence verification"), "/directory?view=licences"],
    [l[11], "/work-permits"],
    [l[12], "/track"],
    [l[13], "/verify"],
  ];

  const preferenceControls = (
    <>
      <select
        aria-label="Navigation language"
        disabled={!preferencesReady}
        value={lang}
        onChange={(e) => changeLang(e.target.value as Locale)}
      >
        <option value="en">English</option>
        <option value="bn">বাংলা</option>
        <option value="ar">العربية</option>
      </select>
      <select
        aria-label="Appearance"
        disabled={!preferencesReady}
        value={theme}
        onChange={(e) => changeTheme(e.target.value as Theme)}
      >
        <option value="auto">{t("System")}</option>
        <option value="light">{t("Light")}</option>
        <option value="dark">{t("Dark")}</option>
      </select>
    </>
  );

  return (
    <Language.Provider value={lang}>
      {publicShell ? <header ref={header} className="marketHeader" data-sticky-navbar
        onKeyDown={(event) => {
          if (event.key !== "Escape") return;
          const focusedPanel = event.target instanceof Element
            ? event.target.closest<HTMLDetailsElement>("details[open]")
            : null;
          const panel = focusedPanel ?? (open ? null : header.current?.querySelector<HTMLDetailsElement>("#navigation > details[open]"));
          if (panel) {
            event.preventDefault();
            panel.querySelector("summary")?.focus();
            panel.open = false;
          } else if (open) {
            event.preventDefault();
            closeMenu();
            menuButton.current?.focus();
          }
        }}
      >
        <div className="utility">
          <div className="wrap utilityInner">
            <Link to="/track">{l[12]}</Link>
            <Link to="/contact">{l[14]}</Link>
            {!display?.brand && <a className="utilityChannel" href={officialFacebookUrl} target="_blank" rel="noopener noreferrer">Facebook</a>}
            {display?.whatsapp && <a className="utilityChannel" href={display.whatsapp} target="_blank" rel="noopener noreferrer">WhatsApp</a>}
            {preferenceControls}
          </div>
        </div>
        <div className="wrap nav">
          <Brand />
          <button
            ref={menuButton}
            className="menu"
            aria-expanded={open}
            aria-controls="navigation"
            onClick={() => open ? closeMenu() : setOpen(true)}
          >
            {l[7]}
          </button>
          <nav
            id="navigation"
            aria-label="Main"
            className={open ? "open" : ""}
            onClick={(e) => {
              if (e.target instanceof Element && e.target.closest("a")) closeMenu();
            }}
          >
            {nav.map(([name, to]) => (
              <NavLink key={to} to={to} end={to === "/"}>
                {name === "Countries" ? l[8] : name === "Support" ? l[4] : t(name)}
              </NavLink>
            ))}
            <details
              className="explore"
              name="main-navigation"
              onBlur={(event) => {
                if (!event.currentTarget.contains(event.relatedTarget))
                  event.currentTarget.open = false;
              }}
            >
              <summary>{l[5]}</summary>
              <div>
                {exploreLinks.map(([name, to]) => (
                  <Link key={to} to={to}>
                    {name}
                  </Link>
                ))}
              </div>
            </details>
            <details className="explore servicesMenu" name="main-navigation" onBlur={(event) => {
              if (!event.currentTarget.contains(event.relatedTarget)) event.currentTarget.open = false;
            }}>
              <summary>{lang === "bn" ? "সেবা ও অংশীদার" : lang === "ar" ? "الخدمات والشركاء" : "Services and partners"}</summary>
              <div className="serviceMenuGrid">
                <section>
                  <strong>{t("Work")}</strong>
                  <Link to="/recruitment">{t("Overseas recruitment")}</Link>
                  <Link to="/work-permits">{l[11]}</Link>
                  <Link to="/countries">{l[8]}</Link>
                  <details className="serviceSubmenu">
                    <summary>{t("Work directories")}</summary>
                    <Link to="/jobs">{l[1]}</Link>
                    <Link to="/professions">{l[9]}</Link>
                    <Link to="/careers">{l[2]}</Link>
                  </details>
                </section>
                <section>
                  <strong>{t("Travel & tours")}</strong>
                  {services.filter((service) => ["travel", "ticketing", "pilgrimage"].includes(service.slug)).map((service) => (
                    <Link key={service.slug} to={"/" + service.slug}>{t(service.name)}</Link>
                  ))}
                </section>
                <section>
                  <strong>{l[3]}</strong>
                  <Link to="/directory">{l[10]}</Link>
                  <Link to="/partnership">{t("Business partnerships")}</Link>
                  <Link to="/digital">{t("Digital services")}</Link>
                  <details className="serviceSubmenu">
                    <summary>{t("Agency registration and verification")}</summary>
                    <Link to="/organizations/register">{t("Register an organization")}</Link>
                    <Link to="/directory?view=licences">{t("RL licence verification")}</Link>
                  </details>
                </section>
              </div>
            </details>
            <Link className="navApply" to="/apply">{t("Apply now")}</Link>
            <Link className="login" to="/login">
              {l[6]} <span aria-hidden="true">↗</span>
            </Link>
          </nav>
        </div>
        {(marketSection || serviceDetail) && (
          <div className="marketReturn">
            <div className="wrap">
              <Link to={marketSection ? { pathname: "/" + section, search } : "/services"}>
                <span className="returnArrow" aria-hidden="true">←</span>
                {marketSection ? (section === "jobs" || section === "careers" ? l[section === "jobs" ? 1 : 2] : t(marketSection)) : l[0]}
              </Link>
            </div>
          </div>
        )}
      </header> : <header className="workspaceTopbar">
        <div className="workspaceTopbarInner">
          <Brand />
          <div className="workspacePreferences">{preferenceControls}</div>
        </div>
      </header>}
      <main id="content" aria-busy={navigation.state !== "idle"}>
        <WorkspaceFrame>
          <Outlet />
        </WorkspaceFrame>
      </main>
      {publicShell && showContact && pathname !== "/contact" && (display?.whatsapp
        ? <a className="floatingContact" href={display.whatsapp} target="_blank" rel="noopener noreferrer" aria-label="WhatsApp" title="WhatsApp"><span aria-hidden="true">↗</span></a>
        : <Link className="floatingContact" to="/contact" aria-label={l[14]} title={l[14]}><span aria-hidden="true">↗</span></Link>)}
      {publicFooter && <PublicFooter logo={<Brand />} brand={publicFooter.brand}
        lang={lang} whatsapp={publicFooter.whatsapp} year={publicFooter.copyrightYear} />}
    </Language.Provider>
  );
}
export function ErrorBoundary() {
  const e = useRouteError();
  return (
    <main id="content" className="wrap page">
      <Brand />
      <h1>
        {isRouteErrorResponse(e) && e.status === 404
          ? "Page unavailable"
          : "This request could not be completed"}
      </h1>
      <p>Please return to the service directory or try again later.</p>
      <Link className="button" to="/services">
        Service directory
      </Link>
    </main>
  );
}
