import { expect, it, vi } from "vitest";
import { loader } from "../../app/routes/executive/report-csv";
const rpc=vi.hoisted(()=>vi.fn());
vi.mock("../../app/.server/platform",()=>({member:async()=>({client:{rpc},headers:new Headers({"Cache-Control":"private, no-store"})})}));
const org="11111111-1111-4111-8111-111111111111",report="22222222-2222-4222-8222-222222222222";
const url=new URL("http://localhost:5175/executive/reports/"+org+"/"+report+"/csv");
const args={url,pattern:url.pathname,params:{org,report},context:{},request:new Request(url)};
it("downloads only the requested saved report, preserves currency and negative amounts",async()=>{
  rpc.mockResolvedValue({data:[{id:report,first_day:"2026-12-01",last_day:"2026-12-03",generated_at:"2026-12-04T00:00:00Z",
    metrics:{leads:1,successful:0,resolved:2,disputes:1,ledger:[{currency:"BDT",book:"partner",entries:2,net:"-12.50"}]}}]});
  const response=await loader(args);
  expect(rpc).toHaveBeenCalledWith("global_executive_reports",{target:org,selected:report});
  expect(response.headers.get("Content-Disposition")).toContain(report+".csv");
  expect(response.headers.get("Cache-Control")).toContain("no-store");
  const lines=(await response.text()).split("\r\n");expect(lines).toHaveLength(6);
  expect(lines.at(-1)).toContain("BDT,partner,-12.50");
});
it("denies CSV download when database scope or assurance fails",async()=>{
  rpc.mockResolvedValue({error:{code:"42501"}});
  await expect(loader(args)).rejects.toMatchObject({init:{status:403}});
});

it("exports operating units and unavailable values without turning missing denominators into zero",async()=>{
 rpc.mockResolvedValue({data:[{id:report,first_day:"2026-01-01",last_day:"2026-01-02",generated_at:"2026-01-03T00:00Z",
 metrics:{leads:0,successful:0,resolved:0,disputes:0,ledger:[],operating:[{id:"spend",unit:"USD",value:"42.50"},{id:"conversion",unit:"%",value:null}]}}]});
 const body=await (await loader(args)).text();expect(body).toContain("USD,,42.50");expect(body).toContain("(%),,,Unavailable");
});

it("does not export a different snapshot when the selected report is missing", async () => {
  rpc.mockResolvedValue({data:[{id: org, metrics: {}}]});
  await expect(loader(args)).rejects.toMatchObject({init:{status:404}});
});


it("reconciles every currency and book against the controlled QA report fixture", async () => {
  const { default: fixture } = await import("../integration/report-reconciliation-fixture.json");
  const { firstDay, lastDay } = fixture.period;
  rpc.mockResolvedValue({ data: [{
    id: report,
    first_day: firstDay,
    last_day: lastDay,
    generated_at: "2026-02-03T01:00:00Z",
    metrics: fixture.expected,
  }] });
  const lines = (await (await loader(args)).text()).split("\r\n");
  expect(lines.slice(1, 5).map((line) => line.split(",").at(-1))).toEqual(["0", "0", "0", "0"]);
  expect(lines.slice(5).map((line) => line.split(",").slice(-3))).toEqual([
    ["BDT", "partner", "4.00"],
    ["BDT", "recruitment", "20.00"],
    ["SAR", "recruitment", "10.00"],
  ]);
  expect(lines.slice(1).every((line) => line.startsWith(org + "," + firstDay + "," + lastDay + ","))).toBe(true);
});
