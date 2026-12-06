import { test, expect } from "@playwright/test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createMemoryRouter, RouterProvider } from "react-router";
import { MarketplaceInvoice, type Invoice } from "../../app/components/MarketplaceInvoice";

test("supplier remittance presents the payable separately from the customer invoice", async ({page}) => {
  const row:Invoice={order:"qa-order",title:"Travel",scope:"Agreed itinerary",currency:"USD",total:"45.99",agreement:"QA agreement",
    invoice:"QA customer invoice",supplier:"QA supplier",bill:"QA supplier bill",due:"30.15",version:"V3",
    receipt:null,status:"awaiting remittance",mayEnter:true,policies:[]};
  const router=createMemoryRouter([{path:"/",Component:()=>createElement(MarketplaceInvoice,{row,attempt:"qa-attempt"})}]);
  try {
    await page.setViewportSize({width:390,height:844});
    await page.setContent(renderToStaticMarkup(createElement(RouterProvider,{router})));
    const invoice=page.getByRole("region",{name:"Marketplace invoice"});
    await expect(invoice.getByText("Agreed itinerary · USD 45.99")).toBeVisible();
    await expect(invoice.getByText("USD 30.15 · V3")).toBeVisible();
    await expect(invoice.getByText("QA supplier · QA supplier bill")).toBeVisible();
    await expect(invoice.getByLabel("Actual supplier remittance reference")).toBeVisible();
  } finally {router.dispose();}
});
