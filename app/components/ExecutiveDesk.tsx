import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link, useSearchParams } from "react-router";
import { lessons } from "../config/executive-lessons";
import {
  counts,
  operatingMetrics,
  type Report,
} from "../core/executive-report";
import { useLabel } from "./Language";
type Org = { id: string; name: string };
import type { demandSummary } from "../core/demand-summary";
type Props = {
  demand?: ReturnType<typeof demandSummary> | null;
  demandUnavailable?: boolean;
  shortcuts: { path: string; label: string }[];
  selectedOrg: string;
  snapshot: Report | null;
  reportUnavailable: boolean;
  title: string;
  name: string | null;
  photo: boolean;
  person: string;
  organizations: Org[];
  memberships: Org[];
  pending: number;
  ready: number;
  children: ReactNode;
};
const sections = [
  ["overview", "Overview", "◈"],
  ["portfolio", "Organization portfolio", "▦"],
  ["agenda", "Daily planner", "◷"],
  ["learning", "Learning academy", "▤"],
  ["governance", "Governance", "◇"],
] as const;
const activities = [
  ["governance", "Review pending decisions"],
  ["portfolio", "Review organization reports"],
  ["learning", "Complete a learning exercise"],
] as const;
function PersonalTools({ person }: { person: string }) {
  const text = useLabel();
  const [day, setDay] = useState("");
  const [plan, setPlan] = useState<string[]>([]);
  const [choice, setChoice] = useState(0);
  const [answer, setAnswer] = useState<number | null>(null);
  const [passed, setPassed] = useState<string[]>([]);
  const lesson = lessons[choice];
  const key = "plg.exec." + person;
  useEffect(() => {
    const now = new Date();
    const date = [
      now.getFullYear(),
      String(now.getMonth() + 1).padStart(2, "0"),
      String(now.getDate()).padStart(2, "0"),
    ].join("-");
    setDay(date);
    function saved(suffix: string, valid: string[]) {
      try {
        const list: unknown = JSON.parse(
          localStorage.getItem(key + suffix) ?? "[]",
        );
        return Array.isArray(list) ? valid.filter((v) => list.includes(v)) : [];
      } catch {
        return [];
      }
    }
    setPlan(
      saved(
        ".plan." + date,
        activities.map((x) => x[0]),
      ),
    );
    setPassed(
      saved(
        ".lessons",
        lessons.map((x) => x.id),
      ),
    );
  }, [key]);
  function save(suffix: string, values: string[]) {
    try {
      localStorage.setItem(key + suffix, JSON.stringify(values));
    } catch {
      /* Private browsing. */
    }
  }
  return (
    <div className="deskPair">
      <section id="agenda" className="deskPanel">
        <p className="eyebrow">{day}</p>
        <h2>{text("Daily planner")}</h2>
        <p>Choose priorities for today on this device.</p>
        {activities.map(([id, label]) => (
          <div className="planRow" key={id}>
            <label>
              <input
                type="checkbox"
                checked={plan.includes(id)}
                onChange={(e) => {
                  const next = e.target.checked
                    ? [...plan, id]
                    : plan.filter((x) => x !== id);
                  setPlan(next);
                  save(".plan." + day, next);
                }}
              />
              {label}
            </label>
            <a href={"#" + id} aria-label={"Open " + label}>
              ↗
            </a>
          </div>
        ))}
      </section>
      <section id="learning" className="deskPanel">
        <p className="eyebrow">Personal executive academy</p>
        <h2>{text("Learning journal")}</h2>
        <p>
          Completed on this device · {passed.length} / {lessons.length}
        </p>
        <label>
          Lesson{" "}
          <select
            lang="bn"
            value={choice}
            onChange={(e) => {
              setChoice(Number(e.target.value));
              setAnswer(null);
            }}
          >
            {lessons.map((l, i) => (
              <option value={i} key={l.id}>
                {l.title}
              </option>
            ))}
          </select>
        </label>
        <details lang="bn" key={lesson.id}>
          <summary>পাঠ ও অনুশীলন খুলুন</summary>
          <p>{lesson.concept}</p>
          <p>{lesson.exercise}</p>
          <strong>{lesson.question}</strong>
          {lesson.options.map((option, i) => (
            <button
              type="button"
              className="quizOption"
              key={option}
              onClick={() => {
                setAnswer(i);
                if (i === lesson.correct && !passed.includes(lesson.id)) {
                  const next = [...passed, lesson.id];
                  setPassed(next);
                  save(".lessons", next);
                }
              }}
            >
              {option}
            </button>
          ))}
          {answer !== null && (
            <p role="status">
              {answer === lesson.correct
                ? "সঠিক উত্তর। পাঠ সম্পন্ন হয়েছে।"
                : "পাঠটি দেখে আবার চেষ্টা করুন।"}
            </p>
          )}
        </details>
      </section>
    </div>
  );
}
export function ExecutiveDesk(p: Props) {
  const text = useLabel();
  const [rail, setRail] = useState(false);
  const org = p.selectedOrg;
  const [, setQuery] = useSearchParams();
  const [hash, setHash] = useState("overview");
  const drawer = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    try {
      setRail(localStorage.getItem("plg.rail") === "compact");
    } catch {
      /* Default expanded. */
    }
    const sync = () => setHash(window.location.hash.slice(1) || "overview");
    sync();
    window.addEventListener("hashchange", sync);
    return () => window.removeEventListener("hashchange", sync);
  }, []);
  const links = sections.map(([id, label, icon]) => (
    <a
      href={"#" + id}
      key={id}
      title={text(label)}
      aria-label={text(label)}
      aria-current={hash === id ? "location" : undefined}
      onClick={() => drawer.current?.close()}
    >
      <span aria-hidden="true">{icon}</span>
      <b>{text(label)}</b>
    </a>
  ));
  return (
    <div className={"executiveShell" + (rail ? " compact" : "")}>
      <aside className="deskRail">
        <button
          type="button"
          title={rail ? "Expand sidebar" : "Collapse sidebar"}
          aria-label={rail ? "Expand sidebar" : "Collapse sidebar"}
          aria-expanded={!rail}
          onClick={() => {
            setRail(!rail);
            try {
              localStorage.setItem("plg.rail", rail ? "expanded" : "compact");
            } catch {
              /* Keep session preference. */
            }
          }}
        >
          {rail ? "▷" : "◁"}
        </button>
        {links}
      </aside>
      <div className="deskBody">
        <button
          type="button"
          className="drawerToggle"
          onClick={() => drawer.current?.showModal()}
        >
          Workspace menu
        </button>
        <dialog
          aria-label="Workspace navigation"
          ref={drawer}
          className="deskDrawer"
        >
          <button type="button" onClick={() => drawer.current?.close()}>
            Close menu
          </button>
          {links}
        </dialog>
        <section id="overview" className="officeBanner">
          {p.photo ? (
            <img src="/account/photo" alt="Your profile" />
          ) : (
            <div className="officeMark" aria-hidden="true">
              {p.title.startsWith("Founder")
                ? "MD"
                : p.title.startsWith("Co-Founder")
                  ? "DMD"
                  : "PL"}
            </div>
          )}
          <div>
            <p className="officeKicker">{text("Executive workspace")}</p>
            <h1>{p.title}</h1>
            {p.name && <p>{p.name}</p>}
            <Link to="/account">Profile &amp; security →</Link>
          </div>
        </section>
        <div className="deskMetrics">
          {[
            [p.organizations.length, "Organizations", "#portfolio"],
            [p.pending, "Pending proposals", "#governance"],
            [p.ready, "Available for your approval", "#governance"],
          ].map(([n, label, to]) => (
            <a key={label} href={String(to)}>
              <strong>{n}</strong>
              <span>{text(String(label))}</span>
            </a>
          ))}
        </div>
        <section id="portfolio" className="deskPanel">
          <p className="eyebrow">Organization portfolio</p>
          <h2>{text("Management & intelligence")}</h2>
          {p.organizations.length ? (
            <>
              <label>
                Organization
                <select
                  value={org}
                  onChange={(e) =>
                    setQuery(
                      { org: e.target.value },
                      { preventScrollReset: true },
                    )
                  }
                >
                  {p.organizations.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.name}
                    </option>
                  ))}
                </select>
              </label>
              <div className="deskLinks">
                <Link to={"/executive/reports/" + org}>
                  Business intelligence &amp; exports
                </Link>
                <Link to={"/executive/fee-policies/" + org}>
                  Financial policies
                </Link>
                {p.memberships.some((o) => o.id === org) && (
                  <Link to={"/organization/" + org}>
                    Open assigned operations
                  </Link>
                )}
                {p.shortcuts.map((s) => (
                  <Link to={"/organization/" + org + "/" + s.path} key={s.path}>
                    {s.label}
                  </Link>
                ))}
              </div>
            </>
          ) : (
            <p>No organizations available.</p>
          )}
          <div className="deskLinks">
            <Link to="/workspace">All assigned workspaces</Link>
            <Link to="/account/security">Security settings</Link>
            <Link to="/account">Security activity</Link>
          </div>
        </section>
        <section className="deskPanel" aria-label="Latest report">
          <h2>{text("Operating overview")}</h2>
          {p.reportUnavailable ? (
            <p role="status">The saved report is temporarily unavailable.</p>
          ) : p.snapshot?.metrics ? (
            <>
              <p>
                {p.snapshot.first_day} — {p.snapshot.last_day} UTC · Latest
                saved report
              </p>
              <dl className="reportGrid">
                {counts.map(([key, label]) => (
                  <div key={key}>
                    <dt>{label}</dt>
                    <dd>{p.snapshot!.metrics![key]}</dd>
                  </div>
                ))}
              </dl>
              <div className="reportBars">
                {(p.snapshot.metrics.operating ?? []).map((row) => (
                  <div key={row.id + row.unit}>
                    <b>{operatingMetrics[row.id][0]}</b>
                    <span>
                      {row.value === null
                        ? "Unavailable"
                        : row.value + " " + row.unit}
                    </span>
                    {row.value !== null &&
                      row.unit === "%" &&
                      Number.isFinite(Number(row.value)) && (
                        <meter
                          aria-label={operatingMetrics[row.id][0]}
                          min="0"
                          max="100"
                          value={Number(row.value)}
                        />
                      )}
                  </div>
                ))}
              </div>
              {p.snapshot.metrics.operating?.some(
                (row) => row.id === "stage_late" && Number(row.value) > 0,
              ) && (
                <p className="notice">
                  Processing deadlines were missed in this reporting period.
                  Review the case history and report dates.
                </p>
              )}
              <h3>Reconciled balances</h3>
              {p.snapshot.metrics.ledger.length ? (
                <ul>
                  {p.snapshot.metrics.ledger.map((row) => (
                    <li key={row.book + row.currency}>
                      {row.book} · {row.net} {row.currency}
                    </li>
                  ))}
                </ul>
              ) : (
                <p>No reconciled entries in this period.</p>
              )}
              <Link
                to={"/executive/reports/" + org + "?report=" + p.snapshot.id}
              >
                Open this report and export
              </Link>
            </>
          ) : (
            <p>No saved report for the selected organization.</p>
          )}
        </section>
        {(p.demand || p.demandUnavailable) && (
          <section className="deskPanel">
            <h2>{text("Country and profession demand")}</h2>
            <p>
              Employer-requested positions grouped by the country workflow and
              advertised profession.
            </p>
            {p.demandUnavailable ? (
              <p role="status">Demand records are temporarily unavailable.</p>
            ) : p.demand?.length ? (
              <div className="scrollTable">
                <table>
                  <caption>Positions by decision</caption>
                  <thead>
                    <tr>
                      <th>Country workflow</th>
                      <th>Profession</th>
                      <th>Approved</th>
                      <th>Awaiting review</th>
                      <th>Declined</th>
                    </tr>
                  </thead>
                  <tbody>
                    {p.demand.map((r) => (
                      <tr key={JSON.stringify([r.workflow, r.profession])}>
                        <th scope="row">{r.workflow}</th>
                        <td>{r.profession}</td>
                        <td>{r.approved}</td>
                        <td>{r.pending}</td>
                        <td>{r.declined}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p>No employer demands recorded.</p>
            )}
          </section>
        )}
        <PersonalTools person={p.person} />
        <section id="governance" className="deskPanel">
          {p.children}
        </section>
      </div>
    </div>
  );
}
