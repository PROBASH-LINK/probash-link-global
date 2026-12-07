import { describe, expect, it } from "vitest";
import { publishedMatches } from "../../app/config/discovery";
import { officialPhoneId, officialWhatsAppNumber, officialWhatsAppUrl } from "../../app/config/public-channels";
import type { Listing } from "../../app/config/services";

describe("public market discovery", () => {
  it("combines the exact published agency with profession, destination and keyword", () => {
    const base: Listing = { id: "sample", title: "Electrical technician", location: "Kuwait", kind: "jobs", summary: "", organization: "QA Agency" };
    const rows = [base, { ...base, organization: "QA Agency Two" }, { ...base, location: "Italy" }, { ...base, title: "Driver" }];
    expect(publishedMatches(rows, new URLSearchParams({ agency: "QA Agency", profession: "electrical", country: "kuwait", q: "technician" }))).toEqual([base]);
    expect(publishedMatches(rows, new URLSearchParams({ agency: "Unknown" }))).toEqual([]);
  });

  it("requires a bound official sender and a valid public telephone destination", () => {
    expect(officialWhatsAppNumber(undefined, "+1 (202) 555-0146")).toBeNull();
    expect(officialWhatsAppNumber(officialPhoneId, officialPhoneId)).toBeNull();
    expect(officialWhatsAppNumber(officialPhoneId, "not a number")).toBeNull();
    const number = officialWhatsAppNumber(officialPhoneId, "+1 (202) 555-0146");
    expect(number).toBe("12025550146");
    expect(officialWhatsAppUrl(number!)).toBe("https://wa.me/12025550146");
  });
});
