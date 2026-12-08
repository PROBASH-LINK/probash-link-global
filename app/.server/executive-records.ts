import { z } from "zod";
import type { member } from "./platform";
import type { ExecutiveRecords } from "../core/executive-directory";

type Client = Awaited<ReturnType<typeof member>>["client"];
const id = z.uuid();
const record = z.object({ id, status: z.string() });
const application = record.extend({ title: z.string(), kind: z.string() });
const custody = record.extend({ application: id, due: z.string() });
const employment = record.extend({ application: id, stages: z.array(z.object({ verified: z.boolean(), due: z.string() })) });
const finance = z.object({ id, reference: z.string(), book: z.string(), amount: z.string(), currency: z.string(), posted: z.boolean(), reconciled: z.boolean() });
const provision = z.object({
  canManage: z.boolean(),
  people: z.array(z.object({ id, email: z.string().nullable(), designation: z.string().nullable() })),
  modules: z.array(z.object({ code: z.string() })),
});

function validated<T>(schema: z.ZodType<T>, result: {data: unknown; error: unknown} | null): T | null {
  if (!result || result.error) return null;
  const parsed = schema.safeParse(result.data);
  return parsed.success ? parsed.data : null;
}

export async function executiveRecords(client: Client, organization: string, provisioning: boolean, assigned: boolean, rights: Readonly<Record<string, unknown>>): Promise<ExecutiveRecords> {
  const args = { target: organization };
  const [management, review, processing, cases, ledger] = await Promise.all([
    provisioning ? client.rpc("global_provision_desk", args) : null,
    assigned ? client.rpc("global_review_queue", args) : null,
    rights.processing === true ? client.rpc("global_processing_desk", args) : null,
    rights.cases === true ? client.rpc("global_case_desk", args) : null,
    rights.finance === true ? client.rpc("global_finance_desk", args) : null,
  ]);
  const staff = validated(provision, management);
  const clients = validated(z.array(application), review);
  const passports = validated(z.object({ cases: z.array(custody) }), processing)?.cases;
  const pipeline = validated(z.object({ cases: z.array(employment) }), cases)?.cases;
  const entries = validated(z.object({ entries: z.array(finance) }), ledger)?.entries;
  const base = "/organization/" + organization;
  const admin = "/executive/organizations/" + organization + "/provisioning";
  const now = Date.now();
  const late = (due: string) => Date.parse(due) < now;
  return {
    users: staff?.canManage ? staff.people.map(row => ({ id: row.id, name: row.email ?? row.id, status: "Active", detail: row.designation ?? undefined, href: admin, action: "Manage membership" })) : null,
    clients: clients?.map(row => ({ id: row.id, name: row.title, status: row.status, detail: row.kind, href: base + "#application-reviews", action: "Application reviews" })) ?? null,
    passports: passports?.map(row => ({ id: row.id, name: row.application, status: row.status, detail: row.due, overdue: row.status !== "returned" && late(row.due), href: base + "/processing", action: "Processing and document custody" })) ?? null,
    pipeline: pipeline?.map(row => ({ id: row.id, name: row.application, status: row.status,
      detail: row.stages.filter(stage => stage.verified).length + " / " + row.stages.length,
      overdue: row.status === "active" && row.stages.some(stage => !stage.verified && late(stage.due)),
      href: base + "/cases", action: "Employment and clearances" })) ?? null,
    finance: entries?.map(row => ({ id: row.id, name: row.reference, status: row.reconciled ? "Reconciled" : row.posted ? "Posted" : "Awaiting approval",
      detail: row.book + " · " + row.amount + " " + row.currency, href: base + "/finance", action: "Accounts and settlements" })) ?? null,
    modules: staff?.modules.map(module => module.code) ?? null,
    overdue: passports?.filter(row => row.status !== "returned" && late(row.due)).length ?? null,
    stageOverdue: pipeline?.filter(row => row.status === "active").reduce((count, row) => count + row.stages.filter(stage => !stage.verified && late(stage.due)).length, 0) ?? null,
  };
}
