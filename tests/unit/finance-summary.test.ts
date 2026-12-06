import { expect, it } from "vitest";
import { financeBookSummary } from "../../app/core/finance-summary";

it("keeps currencies, books and posting stages separate at full ledger precision", () => {
  const base = {book:"partner",currency:"USD",posted:true,reconciled:false};
  const summary = financeBookSummary([
    {...base,amount:"99999999999999.99"}, {...base,amount:"99999999999999.98"},
    {...base,amount:"-0.01",reconciled:true}, {...base,amount:"40.25",posted:false},
    {...base,amount:"80.75",currency:"BDT"}, {...base,amount:"-40.00",book:"recruitment"},
  ]);
  expect(summary).toHaveLength(3);
  expect(summary[1]).toEqual({book:"partner",currency:"USD",pending:{amount:"40.25",count:1},
    posted:{amount:"199999999999999.97",count:2},reconciled:{amount:"-0.01",count:1}});
  expect(summary[0].posted.amount).toBe("80.75");
  expect(summary[2].posted.amount).toBe("-40.00");
});
it("keeps offsetting entries in the reconciliation count", () => {
  const entry={book:"recruitment",currency:"BDT",posted:true,reconciled:true};
  expect(financeBookSummary([{...entry,amount:"1.05"},{...entry,amount:"-1.05"}])[0].reconciled).toEqual({amount:"0.00",count:2});
  expect(financeBookSummary([])).toEqual([]);
});

it("keeps the desk usable when a historical entry needs review", () => {
  const entry={book:"recruitment",currency:"BDT",posted:true,reconciled:false};
  const [group]=financeBookSummary([{...entry,amount:"NaN"},{...entry,amount:"3.00",reconciled:true}]);
  expect(group.posted).toEqual({amount:"Amount requires review",count:1});
  expect(group.reconciled).toEqual({amount:"3.00",count:1});
});
