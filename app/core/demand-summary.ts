type Demand = {
  flow: string;
  title: string;
  seats: number;
  decision: "publish" | "decline" | null;
};
export function demandSummary(items: Demand[]) {
  const groups = new Map<
    string,
    {
      workflow: string;
      profession: string;
      approved: number;
      pending: number;
      declined: number;
    }
  >();
  for (const item of items) {
    const key = JSON.stringify([item.flow, item.title]);
    const row = groups.get(key) ?? {
      workflow: item.flow,
      profession: item.title,
      approved: 0,
      pending: 0,
      declined: 0,
    };
    if (item.decision === "publish") row.approved += item.seats;
    else if (item.decision === "decline") row.declined += item.seats;
    else row.pending += item.seats;
    groups.set(key, row);
  }
  return [...groups.values()].sort(
    (a, b) =>
      a.workflow.localeCompare(b.workflow) ||
      a.profession.localeCompare(b.profession),
  );
}
