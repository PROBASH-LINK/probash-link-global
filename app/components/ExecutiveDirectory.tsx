import { Link, useLocation, useNavigate, useSearchParams } from "react-router";
import { matchingExecutiveRows, recordAccessLabel, type DirectoryRow, type RecordAccess } from "../core/executive-directory";
import { useLabel, WorkflowState } from "./Language";

export function ExecutiveDirectory({ title, rows, actions, supportsLate, openFilter, access }: {
  title: string;
  rows: DirectoryRow[] | null;
  actions?: React.ReactNode;
  supportsLate?: boolean;
  openFilter?: { label: string; closed: string };
  access?: RecordAccess;
}) {
  const text = useLabel();
  const { pathname, hash } = useLocation();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const query = params.get("q") ?? "";
  const status = params.get("status") ?? "";
  const late = supportsLate === true && params.get("late") === "1";
  const open = Boolean(openFilter && params.get("open") === "1");
  function filter(name: string, value: string) {
    const next = new URLSearchParams(params);
    if (value) next.set(name, value);
    else next.delete(name);
    void navigate({ pathname, hash, search: next.toString() }, { replace: true, preventScrollReset: true });
  }
  const statuses = [...new Set(rows?.map(row => row.status))];
  const filtered = rows && matchingExecutiveRows(rows, query, status, late).filter(row => !open || row.status !== openFilter?.closed);
  return <section id={hash.slice(1)} className="deskPanel executiveDirectory">
    <div className="executivePanelHeader">
      <h2>{text(title)}</h2>
      {actions && <div className="deskLinks">{actions}</div>}
    </div>
    {!rows ? <p role="status" className="executiveRecordState" data-state={access ?? "unavailable"}>{text(recordAccessLabel(access))}</p> : <>
      <div className="executiveFilters">
        <label>{text("Search records")}<input type="search" value={query} maxLength={180} onChange={event => filter("q", event.target.value)} /></label>
        <label>{text("Status")}<select value={status} onChange={event => filter("status", event.target.value)}>
          <option value="">{text("All statuses")}</option>
          {status && !statuses.includes(status) && <option value={status}>{text(status.replaceAll("_", " "))}</option>}
          {statuses.map(value => <option key={value} value={value}>{text(value.replaceAll("_", " "))}</option>)}
        </select></label>
        {openFilter && <label>{text(openFilter.label)}<input type="checkbox" checked={open} onChange={event => filter("open", event.target.checked ? "1" : "")} /></label>}
        {supportsLate && <label>{text("Overdue only")}<input type="checkbox" checked={late} onChange={event => filter("late", event.target.checked ? "1" : "")} /></label>}
      </div>
      {filtered?.length ? <div className="scrollTable" tabIndex={0} role="region" aria-label={text(title)}>
        <table>
          <caption>{text(title)} · {filtered.length} / {rows.length}</caption>
          <thead><tr><th scope="col">#</th><th scope="col">{text("Name or reference")}</th><th scope="col">{text("ID")}</th><th scope="col">{text("Status")}</th><th scope="col">{text("Actions")}</th></tr></thead>
          <tbody>{filtered.map((row, index) => <tr key={row.id}>
            <td>{index + 1}</td>
            <th scope="row">{text(row.name)}{row.detail && <small>{row.detail}</small>}</th>
            <td><code>{row.id}</code></td>
            <td><WorkflowState value={row.status} /></td>
            <td>{row.href && <Link to={row.href}>{text(row.action ?? "Open record")}</Link>}</td>
          </tr>)}</tbody>
        </table>
      </div> : <p role="status">{text(rows.length ? "No matching records." : "No records in this organization.")}</p>}
    </>}
  </section>;
}
