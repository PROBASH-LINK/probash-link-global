import { describe, expect, it } from "vitest";
import { generalLedger, type PostedJournal } from "../../app/core/general-ledger";

const original: PostedJournal = { entry: "entry-1", reference: "QA receipt", book: "partner", currency: "USD", amount: "90000000000000.25",
  debit: "CASH", credit: "SALES", at: "2026-03-01T00:30:00+06:00", reversal: false };

describe("general ledger", () => {
  it("brings forward the UTC opening, traces reversals and never mixes books or currencies", () => {
    const reversed = { ...original, entry: "entry-2", reference: "QA reversal", debit: "SALES", credit: "CASH", reversal: true, at: "2026-03-31T23:59:59Z" };
    const rows = generalLedger([original, reversed, { ...original, entry:"bdt", currency:"BDT" }, { ...original, entry:"rec", book:"recruitment" },
      { ...original, entry:"later", at:"2026-04-01T00:00:00Z" }], "2026-03-01", "2026-03-31");
    expect(rows).toHaveLength(6);
    const cash = rows.find(r => r.book==="partner" && r.currency==="USD" && r.account==="CASH");
    expect(cash).toMatchObject({opening:original.amount,debit:"0.00",credit:original.amount,closing:"0.00",lines:[{entry:"entry-2",date:"2026-03-31",debit:false,reversal:true}]});
    expect(rows.find(r=>r.book==="partner" && r.currency==="BDT" && r.account==="SALES")).toMatchObject({closing:"-"+original.amount,lines:[]});
  });
  it("rejects invalid periods and malformed accounting evidence", () => {
    expect(() => generalLedger([], "2026-04-01", "2026-03-31")).toThrow();
    expect(() => generalLedger([{...original,amount:"NaN"}], "", "")).toThrow();
  });
});
