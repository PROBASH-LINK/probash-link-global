import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router";
import { it, expect } from "vitest";
import { ExecutiveDesk } from "../../app/components/ExecutiveDesk";
it.each([
  "Founder & Managing Director",
  "Co-Founder & Deputy Managing Director",
])(
  "renders the shared authorized desk for %s with only returned shortcuts",
  (title) => {
    const html = renderToStaticMarkup(
      createElement(
        MemoryRouter,
        {},
        createElement(ExecutiveDesk, {
          title,
          person: "synthetic",
          name: null,
          photo: false,
          pending: 2,
          ready: 1,
          selectedOrg: "org",
          snapshot: null,
          reportUnavailable: false,
          organizations: [{ id: "org", name: "QA portfolio" }],
          memberships: [],
          shortcuts: [],
          children: "Approval content",
        }),
      ),
    );
    expect(html).toContain(title.replaceAll("&", "&amp;"));
    expect(html).toContain("Priority alerts");
    expect(html).toContain("Executive Reporting &amp; Business Intelligence");
    expect(html).not.toContain("Approval content");
    expect(html).not.toContain("Learning journal");
    expect(html).not.toContain("Open assigned operations");
    expect(html).not.toContain("/organization/org/payroll");
  },
);

it("separates approved and requested positions by workflow version and profession", async () => {
  const { demandSummary } = await import("../../app/core/demand-summary");
  const records = demandSummary([
    { flow: "QA · 2", title: "Driver", seats: 3, decision: "publish" },
    { flow: "QA · 2", title: "Driver", seats: 1, decision: null },
    { flow: "QA · 2", title: "Driver", seats: 2, decision: "decline" },
    { flow: "QA · 3", title: "Driver", seats: 4, decision: "publish" },
  ]);
  expect(records).toHaveLength(2);
  expect(records[0]).toMatchObject({ approved: 3, pending: 1, declined: 2 });
  expect(records[1]).toMatchObject({ approved: 4 });
});

it("keeps the same lesson identity and answer in all ten translated lessons", async () => {
  const { curriculum } = await import("../../app/config/executive-curriculum");
  const original = curriculum("bn");
  for (const language of ["en", "ar"] as const) {
    const translated = curriculum(language);
    expect(translated.map((item) => [item.id, item.correct])).toEqual(
      original.map((item) => [item.id, item.correct]),
    );
    for (const [i, item] of translated.entries()) {
      expect(item.options).toHaveLength(3);
      for (const key of ["title", "question", "concept", "exercise"] as const) {
        expect(item[key].trim()).not.toBe("");
        expect(item[key]).not.toBe(original[i][key]);
      }
      expect(item.options[item.correct]).toBeTruthy();
    }
  }
});

it("distinguishes empty queues, permission denials and unavailable executive data", async () => {
  const { executiveRecords } = await import("../../app/.server/executive-records");
  const org = "11111111-1111-4111-8111-111111111111";
  const lead = { id: "22222222-2222-4222-8222-222222222222", title: "QA lead", reference: "CRM-QA", status: "new" };
  const requested: string[] = [];
  const client = { rpc: async (name: string, args: { target: string }) => {
    expect(args.target).toBe(org);
    requested.push(name);
    if (name === "global_provision_desk") return { data: { canManage: true, people: [], modules: [] }, error: null };
    if (name === "global_review_queue") return { data: [], error: null };
    if (name === "global_processing_desk") return { data: null, error: { code: "42501" } };
    if (name === "global_crm_queue") return { data: { leads: [lead] }, error: null };
    return { data: null, error: { code: "PGRST202" } };
  } } as unknown as Parameters<typeof executiveRecords>[0];
  const result = await executiveRecords(client, org, true, true, { processing: true, cases: true, finance: false, crm: true });
  expect(result.access).toEqual({ users: "ready", clients: "ready", crm: "ready", passports: "restricted",
    pipeline: "unavailable", finance: "restricted", modules: "ready" });
  expect(result.users).toEqual([]);
  expect(result.clients).toEqual([]);
  expect(result.crm).toEqual([{ id: lead.id, name: lead.title, status: lead.status, detail: lead.reference,
    href: "/organization/" + org + "/crm", action: "Open CRM inbox" }]);
  expect(requested).not.toContain("global_finance_desk");
});
