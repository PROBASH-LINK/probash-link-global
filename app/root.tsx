import { useRef, useState } from "react";
import {
  Links,
  Meta,
  Outlet,
  Scripts,
  ScrollRestoration,
  Link,
  NavLink,
  useNavigation,
  useRouteError,
  useRouteLoaderData,
  type LoaderFunctionArgs,
  isRouteErrorResponse,
} from "react-router";
import "./styles/site.css";
import { publicBrand } from "./.server/brand-domain";
export async function loader({ request }: LoaderFunctionArgs) {
  return { brand: await publicBrand(request) };
}
export const meta = () => [{ title: "PROBASH LINK GLOBAL" }];
export const links = () => [{ rel: "icon", href: "/logos/logo-symbol.png" }];
export function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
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
  ["Services", "/services"],
  ["Overseas jobs", "/jobs"],
  ["Careers", "/careers"],
  ["Partners", "/partnership"],
  ["Support", "/support"],
];
export function Brand() {
  const brand = useRouteLoaderData<typeof loader>("root")?.brand;
  return (
    <Link to="/" className="brand">
      <img src="/logos/logo-symbol.png" width="44" height="44" alt="" />
      <span>
        {brand ?? "PROBASH LINK"}<small>{brand ? "PROBASH LINK GLOBAL" : "G L O B A L"}</small>
      </span>
    </Link>
  );
}
export default function App() {
  const [open, setOpen] = useState(false);
  const menuButton = useRef<HTMLButtonElement>(null);
  const navigation = useNavigation();
  return (
    <>
      <header
        onKeyDown={(event) => {
          if (event.key === "Escape" && open) {
            setOpen(false);
            menuButton.current?.focus();
          }
        }}
      >
        <div className="wrap nav">
          <Brand />
          <button
            ref={menuButton}
            className="menu"
            aria-expanded={open}
            aria-controls="navigation"
            onClick={() => setOpen(!open)}
          >
            Menu
          </button>
          <nav
            id="navigation"
            aria-label="Main"
            className={open ? "open" : ""}
            onClick={() => setOpen(false)}
          >
            {nav.map(([name, to]) => (
              <NavLink key={to} to={to}>
                {name}
              </NavLink>
            ))}
            <Link className="login" to="/login">
              Secure login <span aria-hidden="true">↗</span>
            </Link>
          </nav>
        </div>
      </header>
      <main id="content" aria-busy={navigation.state !== "idle"}>
        <Outlet />
      </main>
      <footer>
        <div className="wrap footer">
          <Brand />
          <div>
            <Link to="/about">About</Link>
            <Link to="/directory">Agency directory</Link>
            <Link to="/countries">Countries</Link>
            <Link to="/subscriptions">Subscriptions</Link>
            <Link to="/complaints">Complaints</Link>
            <Link to="/contact">Contact</Link>
          </div>
        </div>
      </footer>
    </>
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
