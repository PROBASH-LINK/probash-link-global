export type DirectoryRow = {
  id: string;
  name: string;
  status: string;
  detail?: string;
  href?: string;
  action?: string;
  overdue?: boolean;
};
export type RecordAccess = "ready" | "restricted" | "unavailable";
export type ExecutiveDirectoryId = "users" | "crm" | "clients" | "passports" | "pipeline" | "finance";
export type ExecutiveRecords = Record<ExecutiveDirectoryId, DirectoryRow[] | null> & {
  access: Record<ExecutiveDirectoryId | "modules", RecordAccess>;
  modules: string[] | null;
  overdue: number | null;
  stageOverdue: number | null;
};

export function recordAccessLabel(access: RecordAccess | undefined) {
  return access === "restricted" ? "Restricted access" : "Data unavailable";
}

export function matchingExecutiveRows(rows: readonly DirectoryRow[], search: string, status: string, late = false) {
  const query = search.trim().toLowerCase();
  return rows.filter(row =>
    (!status || status === row.status) && (!late || row.overdue === true) &&
    (!query || [row.id, row.name, row.detail].some(field => field?.toLowerCase().includes(query))),
  );
}
