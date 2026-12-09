import { useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { Link, useLocation, useNavigate } from "react-router";
import { executiveModuleGroups, executiveModules } from "../config/executive-modules";
import { recordAccessLabel, type ExecutiveDirectoryId, type ExecutiveRecords } from "../core/executive-directory";
import { ExecutiveDirectory } from "./ExecutiveDirectory";
import { ExecutiveOverviewReport } from "./ExecutiveOverviewReport";
import { curriculum } from "../config/executive-curriculum";
import type { Report } from "../core/executive-report";
import { Language, useLabel } from "./Language";
type Org = { id: string; name: string };
import type { demandSummary } from "../core/demand-summary";
type Props = {
  demand?: ReturnType<typeof demandSummary> | null;
  demandUnavailable?: boolean;
  shortcuts: { path: string; label: string }[];
  selectedOrg: string;
  records?: ExecutiveRecords | null;
  subscriptions?: boolean;
  provisioning?: boolean;
  operatingReviews?: number;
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
const primarySections = [
  ["overview", "Overview", "◈"],
  ["portfolio", "Organizations", "▦"],
  ["users", "Users & permissions", "♙"],
  ["crm", "CRM", "◎"],
  ["clients", "Clients & passports", "▤"],
  ["passports", "Passport custody", "◇"],
  ["finance", "Finance", "≋"],
  ["pipeline", "Processing", "⇄"],
  ["hr", "HR & workforce", "▧"],
] as const;
const sections = [
  ["modules", "Module directory", "▥"],
  ["operating-overview", "Operating overview", "◎"],
  ["agenda", "Daily planner", "◷"],
  ["learning", "Learning academy", "▤"],
  ["governance", "Governance", "◇"],
  ["settings", "Settings", "⚙"],
] as const;
const activities = [
  ["governance", "Review pending decisions"],
  ["portfolio", "Review organization reports"],
  ["learning", "Complete a learning exercise"],
] as const;
function PersonalTools({ person, section, sectionLink }: { person: string; section: string; sectionLink: (target: string) => string }) {
  const text = useLabel();
  const [day, setDay] = useState("");
  const [plan, setPlan] = useState<string[]>([]);
  const [choice, setChoice] = useState(0);
  const [answer, setAnswer] = useState<number | null>(null);
  const [passed, setPassed] = useState<string[]>([]);
  const locale = useContext(Language);
  const lessons = curriculum(locale);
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
        curriculum("bn").map((x) => x.id),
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
    <div>
      <section id="agenda" className="deskPanel" hidden={section !== "agenda"}>
        <p className="eyebrow">{day}</p>
        <h2>{text("Daily planner")}</h2>
        <p>{text("Choose priorities for today on this device.")}</p>
        {activities.map(([id, label]) => (
          <div className="planRow" key={id}>
            <label>
              <input
                type="checkbox"
                disabled={!day}
                checked={plan.includes(id)}
                onChange={(e) => {
                  const next = e.target.checked
                    ? [...plan, id]
                    : plan.filter((x) => x !== id);
                  setPlan(next);
                  save(".plan." + day, next);
                }}
              />
              {text(label)}
            </label>
            <Link to={sectionLink(id)} aria-label={text(label)}>↗</Link>
          </div>
        ))}
      </section>
      <section id="learning" className="deskPanel" hidden={section !== "learning"}>
        <p className="eyebrow">{text("Personal executive academy")}</p>
        <h2>{text("Learning journal")}</h2>
        <p>
          {text("Completed on this device")} · {passed.length} /{" "}
          {lessons.length}
        </p>
        <label>
          {text("Lesson")}{" "}
          <select
            lang={locale}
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
        <details lang={locale} key={lesson.id}>
          <summary>{text("Open lesson and exercise")}</summary>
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
                ? text("Correct. Lesson completed.")
                : text("Review the lesson and try again.")}
            </p>
          )}
        </details>
      </section>
    </div>
  );
}
export function ExecutiveDesk(p: Props) {
  const text = useLabel();
  const org = p.selectedOrg;
  const [compact, setCompact] = useState(false);
  const [hydrated, setHydrated] = useState(false);
  const shell = useRef<HTMLDivElement>(null);
  useEffect(() => {
    setHydrated(true);
    try { setCompact(localStorage.getItem("plg.rail") === "compact"); } catch { /* Device preference is optional. */ }
    const topbar = document.querySelector(".workspaceTopbar");
    const frame = shell.current;
    if (!topbar || !frame) return;
    const update = () => frame.style.setProperty("--workspace-top-inset", topbar.getBoundingClientRect().height + "px");
    update();
    const observer = new ResizeObserver(update);
    observer.observe(topbar);
    return () => observer.disconnect();
  }, []);
  function toggleRail() {
    setCompact(!compact);
    try { localStorage.setItem("plg.rail", compact ? "expanded" : "compact"); } catch { /* Use the current preference. */ }
  }
  const { pathname, search, hash } = useLocation();
  const navigate = useNavigate();
  const drawer = useRef<HTMLDialogElement>(null);
  const records = p.records;
  const base = "/organization/" + org;
  const provisioning = "/executive/organizations/" + org + "/provisioning";
  const assigned = p.memberships.some(item => item.id === org);
  const directories: { id: ExecutiveDirectoryId; title: string }[] = [
    { id: "users", title: "User directory" },
    { id: "crm", title: "CRM lead directory" },
    { id: "clients", title: "Client applications" },
    { id: "passports", title: "Passport custody" },
    { id: "pipeline", title: "Processing pipeline" },
    { id: "finance", title: "Finance directory" },
  ];
  const target = hydrated ? hash.slice(1) : "";
  const currentDirectory = directories.find(directory => directory.id === target);
  const section = currentDirectory || [...primarySections, ...sections].some(item => item[0] === target && item[0] !== "hr") ? target : "overview";

  function scopedQuery(organization = org) {
    const query = new URLSearchParams(search);
    if (organization) query.set("org", organization);
    for (const key of ["q", "status", "late", "open", "module"]) query.delete(key);
    return query;
  }
  function sectionLink(destination: string, key?: string, value?: string) {
    const query = scopedQuery();
    if (key && value) query.set(key, value);
    return pathname + (query.size ? "?" + query : "") + "#" + destination;
  }
  function navigation(showGroups = true) {
    return <>
      {[...primarySections, ...sections].map(([id, label, icon]) => <Link
        to={id === "hr" ? sectionLink("modules", "module", "M21") : sectionLink(id)} key={id}
        aria-label={text(label)} title={text(label)}
        aria-current={(section === id && !(id === "modules" && focusModule)) || (id === "hr" && section === "modules" && focusModule?.code === "M21") ? "location" : undefined}
        onClick={() => drawer.current?.close()}>
        <span aria-hidden="true">{icon}</span><b>{text(label)}</b>
      </Link>)}
      {showGroups && <nav aria-label={text("Business modules")} className="executiveModuleNav">
        {executiveModuleGroups.map(group => <details key={group.name}>
          <summary>{text(group.name)}</summary>
          <ul>{group.modules.map(module => <li key={module.code}>
            <Link to={sectionLink("modules", "module", module.code)}
              aria-current={section === "modules" && focusModule?.code === module.code ? "location" : undefined}
              onClick={() => drawer.current?.close()}>{text(module.name)}</Link>
          </li>)}</ul>
        </details>)}
      </nav>}
    </>;
  }

  const caseCounts = records?.pipeline?.reduce<Record<string, number>>((result, row) => {
    result[row.status] = (result[row.status] ?? 0) + 1;
    return result;
  }, {});
  const pipelineStages = caseCounts && [...new Set(["active", "closed_successfully", "closed_with_resolution", ...Object.keys(caseCounts)])];
  const pendingFinance = records?.finance?.filter(row => row.status === "Awaiting approval").length;
  const metrics = [
    [p.organizations.length, "Organizations", sectionLink("portfolio"), "▦", "ready"],
    [records?.users?.length, "Active workforce members", sectionLink("users"), "♙", records?.access.users],
    [records?.clients?.length, "Client applications", sectionLink("clients"), "▤", records?.access.clients],
    [records?.passports?.filter(row => row.status !== "returned").length, "Open custody cases", sectionLink("passports", "open", "1"), "◇", records?.access.passports],
    [records?.crm?.filter(row => row.status !== "closed").length, "Open CRM leads", sectionLink("crm", "open", "1"), "◎", records?.access.crm],
    [records?.pipeline?.filter(row => row.status === "active").length, "Active processing cases", sectionLink("pipeline", "status", "active"), "⇄", records?.access.pipeline],
    [pendingFinance, "Awaiting finance approval", sectionLink("finance", "status", "Awaiting approval"), "≋", records?.access.finance],
    [records?.pipeline?.filter(row => row.status === "closed_successfully").length, "Successful employment closures", sectionLink("pipeline", "status", "closed_successfully"), "✓", records?.access.pipeline],
  ] as const;
  const focusModule = executiveModules.find(module => module.code === new URLSearchParams(search).get("module"));
  const selectedActions = p.shortcuts.filter(shortcut => !focusModule || focusModule.paths?.includes(shortcut.path));
  const financeShortcut = p.shortcuts.find(shortcut => shortcut.path === "finance");
  const quickActions = [
    p.provisioning ? [provisioning, "Organization provisioning and user management", "▦"] : null,
    assigned ? [base, "Open assigned operations", "↗"] : null,
    records?.access.crm === "ready" ? [base + "/crm", "Open CRM inbox", "◎"] : null,
    org ? ["/executive/reports/" + org, "Business intelligence & exports", "▤"] : null,
    [sectionLink("users"), "User directory", "♙"],
    [sectionLink("modules"), "Module directory", "▥"],
  ];
  return <div ref={shell} className={"executiveShell executiveCommand" + (compact ? " compact" : "")}>
    <aside className="deskRail" aria-label={text("Executive workspace")}>
      <button type="button" onClick={toggleRail} aria-expanded={!compact}
        aria-label={text(compact ? "Expand sidebar" : "Collapse sidebar")}>{compact ? "▷" : "◁"}</button>
      {navigation(!compact)}
      {compact && <button type="button" aria-label={text("Business modules")} onClick={() => drawer.current?.showModal()}>▥</button>}
    </aside>
    <div className="deskBody">
      <header className="officeBanner">
        <button type="button" className="drawerToggle" onClick={() => drawer.current?.showModal()}>{text("Workspace menu")}</button>
        <div className="executiveIdentity">
          {p.photo ? <img src="/account/photo" alt={text("Your profile")} /> : <div className="officeMark" aria-hidden="true">
            {p.title.startsWith("Founder") ? "MD" : p.title.startsWith("Co-Founder") ? "DMD" : "PL"}
          </div>}
          <div><h1>{p.title}</h1>{p.name && <p>{p.name}</p>}</div>
        </div>
        {p.organizations.length > 0 && <label className="executiveOrgSelect">{text("Organization")}
          <select value={org} onChange={event => void navigate({ pathname, search: scopedQuery(event.target.value).toString(), hash }, { preventScrollReset: true })}>
            {p.organizations.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
        </label>}
        <Link to="/account" className="executiveProfileControl" aria-label={text("Profile & security")} title={text("Profile & security")}>
          <span aria-hidden="true">◉</span><b>{text("Profile & security")}</b>
        </Link>
      </header>
      <dialog aria-label={text("Workspace navigation")} ref={drawer} className="deskDrawer">
        <button type="button" onClick={() => drawer.current?.close()}>{text("Close menu")}</button>{navigation()}
      </dialog>
      {section === "overview" && <section id="overview" className="executiveOverview">
        <h2>{text("Overview")}</h2>
        <div className="deskMetrics">{metrics.map(([value, label, to, icon, access]) => <Link
          key={label} to={to} data-state={value == null ? access ?? "unavailable" : value === 0 ? "empty" : "ready"}>
          <span className="executiveMetricName"><span aria-hidden="true">{icon}</span>{text(label)}</span>
          <strong>{value ?? "—"}</strong>
          {value == null && <small>{text(recordAccessLabel(access))}</small>}
          {value === 0 && <small>{text("No records")}</small>}
        </Link>)}</div>
        <div className="executiveOverviewGrid">
          <section className="deskPanel executivePipeline">
            <div className="executivePanelHeader"><h3>{text("Processing pipeline")}</h3><Link to={sectionLink("pipeline")}>{text("View cases")}</Link></div>
            {caseCounts ? records?.pipeline?.length ? <ul className="executivePipelineList">
              {pipelineStages?.map(status => <li key={status}>
                <Link to={sectionLink("pipeline", "status", status)}>
                  <span>{text(status.replaceAll("_", " "))}</span><strong>{caseCounts[status] ?? 0}</strong>
                  <meter min={0} max={records.pipeline?.length} value={caseCounts[status] ?? 0} aria-label={text(status.replaceAll("_", " "))} />
                </Link>
              </li>)}
            </ul> : <p>{text("No records in this organization.")}</p> :
              <p className="executiveRecordState" data-state={records?.access.pipeline ?? "unavailable"}>{text(recordAccessLabel(records?.access.pipeline))}</p>}
          </section>
          <section className="deskPanel executiveAlerts">
            <h3>{text("Priority alerts")}</h3>
            <ul className="executiveCompactList">
              {(records?.stageOverdue ?? 0) > 0 && <li data-priority="urgent"><Link to={sectionLink("pipeline", "late", "1")}>{text("Overdue processing stages")}<strong>{records?.stageOverdue}</strong></Link></li>}
              {(records?.overdue ?? 0) > 0 && <li data-priority="urgent"><Link to={sectionLink("passports", "late", "1")}>{text("Overdue custody cases")}<strong>{records?.overdue}</strong></Link></li>}
              {(pendingFinance ?? 0) > 0 && <li data-priority="review"><Link to={sectionLink("finance", "status", "Awaiting approval")}>{text("Awaiting finance approval")}<strong>{pendingFinance}</strong></Link></li>}
              {!!p.operatingReviews && <li data-priority="review"><Link to={provisioning+"#executive-operations"}>{text("Executive operating access")}<strong>{p.operatingReviews}</strong></Link></li>}
              <li><Link to={sectionLink("governance")}>{text("Available for your approval")}<strong>{p.ready} / {p.pending}</strong></Link></li>
            </ul>
          </section>
          <section className="deskPanel executiveActions">
            <h3>{text("Quick actions")}</h3>
            <div className="executiveQuickActions">{quickActions.map(action => action && <Link key={action[0]} to={action[0]}>
              <span aria-hidden="true">{action[2]}</span><b>{text(action[1])}</b><span aria-hidden="true">↗</span>
            </Link>)}</div>
          </section>
        </div>
      </section>}
      {section === "portfolio" && <ExecutiveDirectory title="Organization portfolio"
        rows={p.organizations.map(item => ({ id: item.id, name: item.name, status: "Active", href: "/executive/reports/" + item.id, action: "Reports" }))}
        actions={<>
          {assigned && <Link to={base}>{text("Open assigned operations")}</Link>}
          {p.provisioning && <Link to={provisioning}>{text("Organization provisioning and user management")}</Link>}
          <Link to="/organizations/register">{text("Organization registration and activation")}</Link>
          <Link to="/directory?view=licences">{text("RL licence verification")}</Link>
        </>} />}
      {currentDirectory && <ExecutiveDirectory key={section} title={currentDirectory.title}
        rows={records?.[currentDirectory.id] ?? null} access={records?.access[currentDirectory.id]}
        supportsLate={section === "passports" || section === "pipeline"}
        openFilter={section === "crm" ? { label: "Open leads only", closed: "closed" } : section === "passports" ? { label: "Open custody only", closed: "returned" } : undefined} actions={<>
          <Link to={sectionLink("portfolio")}>{text("Organization portfolio")}</Link>
          {section === "crm" && records?.access.crm === "ready" && <Link to={base + "/crm"}>{text("Open CRM inbox")}</Link>}
          {section === "users" && p.provisioning && <Link to={provisioning}>{text("Organization provisioning and user management")}</Link>}
          {section === "finance" && org && <>
            {financeShortcut && <Link to={base + "/" + financeShortcut.path}>{text(financeShortcut.label)}</Link>}
            <Link to={"/executive/fee-policies/" + org}>{text("Financial policies")}</Link>
          </>}
          {section === "passports" && <Link to="/work/custody-recovery">{text("Custody recovery")}</Link>}
        </>} />}
      {section === "modules" && <section className="executiveModuleDirectory">
        <ExecutiveDirectory title="Module directory" rows={(focusModule ? [focusModule] : executiveModules).map(module => ({
          id: module.code, name: module.name, status: records?.modules ? records.modules.includes(module.code) ? "Entitled" : "Not entitled" : recordAccessLabel(records?.access.modules),
          href: sectionLink("modules", "module", module.code), action: "View module actions",
        }))} actions={focusModule && <Link to={sectionLink("modules")}>{text("Show all modules")}</Link>} />
        <div className="deskPanel">
          <h2>{text("Available actions")}</h2>
          <div className="deskLinks">
            {focusModule?.section && <Link to={sectionLink(focusModule.section)}>{text(focusModule.name)}</Link>}
            {(!focusModule || focusModule.code === "M05") && p.subscriptions && <Link to={"/work/subscriptions?org=" + org}>{text("Subscription plans and activation")}</Link>}
            {selectedActions.map(shortcut => <Link key={shortcut.path} to={base + "/" + shortcut.path}>{text(shortcut.label)}</Link>)}
          </div>
        </div>
      </section>}
      {section === "operating-overview" && <ExecutiveOverviewReport org={org} snapshot={p.snapshot}
        reportUnavailable={p.reportUnavailable} demand={p.demand} demandUnavailable={p.demandUnavailable} />}
      {(section === "agenda" || section === "learning") && <PersonalTools key={p.person} person={p.person} section={section} sectionLink={sectionLink} />}
      {section === "governance" && <section id="governance" className="deskPanel">{p.children}</section>}
      {section === "settings" && <section id="settings" className="deskPanel">
        <h2>{text("Settings")}</h2>
        <div className="deskLinks"><Link to="/account">{text("Profile & security")}</Link>
          <Link to="/account/security">{text("Security settings")}</Link><Link to="/workspace">{text("All assigned workspaces")}</Link></div>
      </section>}
    </div>
  </div>;
}
