import { describe, expect, it } from "vitest";
import {
  saveApplicationReturn,
  takeApplicationReturn,
} from "../../app/.server/application-return";
const origin = "http://localhost:5175";
describe("application handoff", () => {
  it("retains only the internal application reference and consumes the cookie", () => {
    const response = new Headers();
    saveApplicationReturn(
      new Request(origin + "/request/travel?untrusted=private"),
      response,
    );
    const cookie = response.get("set-cookie")!;
    expect(cookie).toContain("HttpOnly");
    expect(cookie).not.toContain("untrusted");
    const next = new Headers();
    expect(
      takeApplicationReturn(
        new Request(origin, { headers: { Cookie: cookie.split(";")[0] } }),
        next,
      ),
    ).toBe("/request/travel");
    expect(next.get("set-cookie")).toContain("Max-Age=0");
  });
  it("preserves public work selection while leaving free text out of an authenticated return", () => {
    const path = "/jobs/20000000-0000-4000-8000-000000000001";
    const headers = new Headers();
    saveApplicationReturn(new Request(origin + path + "?country=qatar&work=warehouse-worker&profession=logistics&q=private&agency=other&sort=name"), headers);
    const cookie = headers.get("set-cookie")!.split(";")[0];
    expect(takeApplicationReturn(new Request(origin, { headers: { Cookie: cookie } }), new Headers())).toBe(
      path + "?country=qatar&profession=logistics&work=warehouse-worker&sort=name",
    );
  });
  it.each([
    "https://example.invalid",
    "//example.invalid",
    "/executive",
    "/request/travel/extra",
    "%invalid",
  ])("discards out-of-scope return %s", (value) => {
    const request = new Request(origin, {
      headers: {
        Cookie: "plg_application_return=" + encodeURIComponent(value),
      },
    });
    expect(takeApplicationReturn(request, new Headers())).toBeNull();
  });
});
