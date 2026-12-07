import { beforeEach, expect, it, vi } from "vitest";
const {txt,rpc,session}=vi.hoisted(()=>({txt:vi.fn(),rpc:vi.fn(),session:vi.fn()}));
vi.mock("node:dns/promises",()=>({Resolver:class {resolveTxt=txt}}));
vi.mock("../../app/.server/platform",()=>({session}));
import { publicBrand } from "../../app/.server/brand-domain";

beforeEach(()=>{vi.clearAllMocks();session.mockReturnValue({client:{rpc}});
  rpc.mockResolvedValue({data:[{label:"Agency A",token:"one"},{label:"Agency B",token:"two"}]});});
it("serves only the brand with a matching DNS proof for the exact request hostname",async()=>{
  const req=new Request("https://travel.example.org/services",{headers:{Cookie:"fixture=private","X-Forwarded-Host":"other.example.net"}});
  txt.mockResolvedValue([["probash-","link=two"]]);
  expect(await publicBrand(req)).toBe("Agency B");expect(txt).toHaveBeenCalledWith("_probash-link.travel.example.org");
  expect(rpc).toHaveBeenCalledWith("global_brand_lookup",{domain_name:"travel.example.org"});
  expect(session.mock.calls[0][0].headers.has("Cookie")).toBe(false);
  txt.mockResolvedValue([["probash-link=one"],["probash-link=two"]]);expect(await publicBrand(req)).toBe(null);
  txt.mockRejectedValue(new Error("unresolved"));expect(await publicBrand(req)).toBe(null);
});
it("keeps localhost and unknown organizations on the platform brand",async()=>{
  expect(await publicBrand(new Request("http://localhost:5175"))).toBe(null);expect(rpc).not.toHaveBeenCalled();
  rpc.mockResolvedValue({data:[]});expect(await publicBrand(new Request("https://unknown.example.org"))).toBe(null);
  expect(txt).not.toHaveBeenCalled();
});
