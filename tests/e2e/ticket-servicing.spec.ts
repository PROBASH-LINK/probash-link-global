import { test, expect } from "@playwright/test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createMemoryRouter, RouterProvider } from "react-router";
import TicketServicing from "../../app/routes/partner/ticket-servicing";

test("customer sees the replacement itinerary and separate fee and refund before consenting", async ({ page }) => {
  const desk = { owner:true, provider:false, finance:false, currency:"USD", policies:[],
    segments:[{id:"leg", flight:"ZZ101", origin:"DAC", destination:"JED", status:"issued", ticket:"QA-123"}],
    requests:[{id:"change",segment:"leg",kind:"change",state:"quoted",reason:"Later departure",terms:"Replacement fare terms",
      expires:"2099-01-01",live:true,flight:"ZZ202",origin:"DAC",destination:"RUH",departs:"2099-02-01T00:00Z",arrives:"2099-02-01T05:00Z",
      costs:[{kind:"fee",amount:"5.00",version:"V1",state:"awaiting_receipt"},{kind:"refund",amount:"14.00",version:"V1",state:"awaiting_receipt"}]}] };
  const router=createMemoryRouter([{path:"/",id:"ticket",Component:TicketServicing}],{hydrationData:{loaderData:{ticket:{target:null,attempt:"qa",desk}}}});
  try {
    await page.setViewportSize({width:390,height:844});
    await page.setContent(renderToStaticMarkup(createElement(RouterProvider,{router})));
    await expect(page.getByText(/Replacement · ZZ202 · DAC → RUH/)).toBeVisible();
    await expect(page.getByText(/Customer fee · USD 5.00/)).toBeVisible();
    await expect(page.getByText(/Refund to customer · USD 14.00/)).toBeVisible();
    await expect(page.getByRole("button",{name:"Accept itinerary, fees and refund"})).toBeVisible();
    await expect(page.getByRole("button",{name:"Record reissued ticket"})).toHaveCount(0);
  } finally {router.dispose();}
});
