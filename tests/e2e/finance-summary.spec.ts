import {test,expect} from "@playwright/test";
import {createElement} from "react";
import {renderToStaticMarkup} from "react-dom/server";
import {createMemoryRouter,RouterProvider} from "react-router";
import Finance, {ErrorBoundary as FinanceErrorBoundary} from "../../app/routes/organization/finance";
import {Language} from "../../app/components/Language";
import {financeBookSummary} from "../../app/core/finance-summary";

test("finance staff can distinguish posted and reconciled amounts on a phone",async({page})=>{
  const summary=financeBookSummary([{book:"partner",currency:"USD",amount:"42.35",posted:true,reconciled:false},
    {book:"partner",currency:"USD",amount:"-10.00",posted:true,reconciled:true}]);
  const router=createMemoryRouter([{path:"/",id:"finance",Component:Finance}],{hydrationData:{loaderData:{finance:{
    desk:{entry:false,approve:false,reconcile:false,entries:[],policies:[]},journal:{mappings:[],journals:[{entry:"journal",reference:"QA receipt",book:"partner",currency:"USD",amount:"42.35",debit:"QA-DR",credit:"QA-CR",at:"2026-12-01",reversal:false}]},summary,fees:[],settlements:[],key:"fixture",
  }}}});
  try {
    await page.setViewportSize({width:390,height:844});
    await page.setContent(renderToStaticMarkup(createElement(RouterProvider,{router})));
    const ledger=page.getByRole("region",{name:"General ledger"});
    await ledger.getByText("partner · USD · QA-DR · closing 42.35").click();
    await expect(ledger.getByRole("link",{name:"2026-12-01 · QA receipt"})).toHaveAttribute("href","#journal-journal");
    await expect(ledger.locator("details[open]").getByText("Opening balance")).toBeVisible();
    const journals=page.getByRole("region",{name:"Accounting journals"});
    await expect(journals.getByText("Debit · QA-DR")).toBeVisible();
    await expect(journals.getByText("Credit · QA-CR")).toBeVisible();
    await expect(journals.getByText("USD 42.35")).toHaveCount(2);
    const books=page.getByRole("region",{name:"Book balances"});
    await expect(books.getByRole("heading",{name:"partner · USD"})).toBeVisible();
    await expect(books.getByText("42.35 · 1 entry")).toBeVisible();
    await expect(books.getByText("-10.00 · 1 entry")).toBeVisible();
  } finally {router.dispose();}
});

test("Finance permission errors remain in the workspace and hide the internal response", async ({page}) => {
  const router = createMemoryRouter([
    {path: "/", id: "finance", Component: Finance, ErrorBoundary: FinanceErrorBoundary},
  ], {
    hydrationData: {
      errors: {finance: {status: 403, statusText: "Forbidden", internal: false, data: "QA backend diagnostic"}},
    },
  });

  try {
    await page.setContent(renderToStaticMarkup(createElement(
      Language.Provider, {value: "bn"}, createElement(RouterProvider, {router}),
    )));
    await expect(page.getByRole("heading", {name: "অর্থ ও হিসাব বিভাগে প্রবেশের অনুমতি প্রয়োজন"})).toBeVisible();
    await expect(page.getByRole("link", {name: "আমার কর্মক্ষেত্র"})).toHaveAttribute("href", "/workspace");
    await expect(page.getByText("QA backend diagnostic")).toHaveCount(0);
  } finally {
    router.dispose();
  }
});
