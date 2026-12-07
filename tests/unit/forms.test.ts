import { ownOrigin } from "../../app/.server/release-origin";
import { describe, it, expect } from "vitest";
import {
  applicationInput,
  contactInput,
  serviceInput,
} from "../../app/core/validation/forms";
const key = "20000000-0000-4000-8000-000000000001";
describe("public forms", () => {
  it("requires explicit contact consent", () =>
    expect(
      contactInput.safeParse({
        key,
        topic: "support",
        email: "demo@example.invalid",
        subject: "Demo support",
      }).success,
    ).toBe(false));
  it("rejects invalid topics", () =>
    expect(
      contactInput.safeParse({
        key,
        topic: "admin",
        email: "demo@example.invalid",
        subject: "Demo support",
        consent: "yes",
      }).success,
    ).toBe(false));
  it("accepts a valid enquiry", () =>
    expect(
      contactInput.safeParse({
        key,
        topic: "support",
        email: "demo@example.invalid",
        subject: "Demo support",
        consent: "yes",
      }).success,
    ).toBe(true));
  it("rejects empty application statements", () =>
    expect(
      applicationInput.safeParse({ id: key, statement: "  " }).success,
    ).toBe(false));
  it("requires a stable service request key", () =>
    expect(
      serviceInput.safeParse({
        title: "Training",
        detail: "A fictional service request",
      }).success,
    ).toBe(false));
  it("accepts local form origin", () =>
    expect(
      ownOrigin(
        new Request("http://localhost:5175/contact", {
          headers: { Origin: "http://localhost:5175" },
        }),
      ),
    ).toBe(true));
  it("rejects cross-origin mutations", () =>
    expect(
      ownOrigin(
        new Request("http://localhost:5175/contact", {
          headers: { Origin: "https://example.invalid" },
        }),
      ),
    ).toBe(false));
});
