export type DirectoryRow = {
  id: string;
  name: string;
  status: string;
  detail?: string;
  href?: string;
  action?: string;
  overdue?: boolean;
};
export type ExecutiveRecords = {
  users: DirectoryRow[] | null;
  clients: DirectoryRow[] | null;
  passports: DirectoryRow[] | null;
  pipeline: DirectoryRow[] | null;
  finance: DirectoryRow[] | null;
  modules: string[] | null;
  overdue: number | null;
  stageOverdue: number | null;
};

export function matchingExecutiveRows(rows: readonly DirectoryRow[], search: string, status: string, late = false) {
  const query = search.trim().toLowerCase();
  return rows.filter(row =>
    (!status || status === row.status) && (!late || row.overdue === true) &&
    (!query || [row.id, row.name, row.detail].some(field => field?.toLowerCase().includes(query))),
  );
}
