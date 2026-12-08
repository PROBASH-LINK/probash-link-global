import { z } from "zod";
import type { member } from "./platform";
import type { ExecutiveRecords, RecordAccess } from "../core/executive-directory";

type Client = Awaited<ReturnType<typeof member>>["client"];
type RpcResult = { data: unknown; error: { code?: string } | null } | null;

const id = z.uuid();
const record = z.object({ id, status: z.string() });
const application = record.extend({ title: z.string(), kind: z.string() });
const custody = record.extend({ application: id, due: z.string() });
const employment = record.extend({ application: id, stages: z.array(z.object({ verified: z.boolean(), due: z.string() })) });
const lead = record.extend({ title: z.string(), reference: z.string() });
const finance = z.object({ id, reference: z.string(), book: z.string(), amount: z.string(), currency: z.string(), posted: z.boolean(), reconciled: z.boolean() });
const provision = z.object({
  canManage: z.boolean(),
  people: z.array(z.object({ id, email: z.string().nullable(), designation: z.string().nullable() })),
  modules: z.array(z.object({ code: z.string() })),
});

function read<T>(schema: z.ZodType<T>, result: RpcResult, permitted: unknown): { value: T | null; access: RecordAccess } {
  if (permitted === false || result?.error?.code === "42501") return { value: null, access: "restricted" };
  if (!result || result.error) return { value: null, access: "unavailable" };
  const parsed = schema.safeParse(result.data);
  return parsed.success ? { value: parsed.data, access: "ready" } : { value: null, access: "unavailable" };
}

export async function executiveRecords(
  client: Client, organization: string, managementAccess: boolean | null, assignmentAccess: boolean | null,
  rights: Readonly<Record<string, unknown>>,
): Promise<ExecutiveRecords> {
  const args = { target: organization };
  const [management, review, processing, cases, ledger, inbox] = await Promise.all([
    managementAccess === true ? client.rpc("global_provision_desk", args) : null,
    assignmentAccess === true ? client.rpc("global_review_queue", args) : null,
    rights.processing === true ? client.rpc("global_processing_desk", args) : null,
    rights.cases === true ? client.rpc("global_case_desk", args) : null,
    rights.finance === true ? client.rpc("global_finance_desk", args) : null,
    rights.crm === true ? client.rpc("global_crm_queue", args) : null,
  ]);
  const staff = read(provision, management, managementAccess);
  const clients = read(z.array(application), review, assignmentAccess);
  const passports = read(z.object({ cases: z.array(custody) }), processing, rights.processing);
  const pipeline = read(z.object({ cases: z.array(employment) }), cases, rights.cases);
  const entries = read(z.object({ entries: z.array(finance) }), ledger, rights.finance);
  const crm = read(z.object({ leads: z.array(lead) }), inbox, rights.crm);
  const base = "/organization/" + organization;
  const admin = "/executive/organizations/" + organization + "/provisioning";
  const now = Date.now();
  const late = (due: string) => Date.parse(due) < now;
  return {
    access: {
      users: staff.value && !staff.value.canManage ? "restricted" : staff.access,
      modules: staff.access,
      crm: crm.access,
      clients: clients.access,
      passports: passports.access,
      pipeline: pipeline.access,
      finance: entries.access,
    },
    users: staff.value?.canManage ? staff.value.people.map(row => ({ id: row.id, name: row.email ?? row.id, status: "Active", detail: row.designation ?? undefined, href: admin, action: "Manage membership" })) : null,
    crm: crm.value?.leads.map(row => ({ id: row.id, name: row.title, status: row.status, detail: row.reference, href: base + "/crm", action: "Open CRM inbox" })) ?? null,
    clients: clients.value?.map(row => ({ id: row.id, name: row.title, status: row.status, detail: row.kind, href: base + "#application-reviews", action: "Application reviews" })) ?? null,
    passports: passports.value?.cases.map(row => ({ id: row.id, name: row.application, status: row.status, detail: row.due, overdue: row.status !== "returned" && late(row.due), href: base + "/processing", action: "Processing and document custody" })) ?? null,
    pipeline: pipeline.value?.cases.map(row => ({ id: row.id, name: row.application, status: row.status,
      detail: row.stages.filter(stage => stage.verified).length + " / " + row.stages.length,
      overdue: row.status === "active" && row.stages.some(stage => !stage.verified && late(stage.due)),
      href: base + "/cases", action: "Employment and clearances" })) ?? null,
    finance: entries.value?.entries.map(row => ({ id: row.id, name: row.reference, status: row.reconciled ? "Reconciled" : row.posted ? "Posted" : "Awaiting approval",
      detail: row.book + " · " + row.amount + " " + row.currency, href: base + "/finance", action: "Accounts and settlements" })) ?? null,
    modules: staff.value?.modules.map(module => module.code) ?? null,
    overdue: passports.value?.cases.filter(row => row.status !== "returned" && late(row.due)).length ?? null,
    stageOverdue: pipeline.value?.cases.filter(row => row.status === "active").reduce((count, row) => count + row.stages.filter(stage => !stage.verified && late(stage.due)).length, 0) ?? null,
  };
}
