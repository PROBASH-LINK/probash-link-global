import { expect, test } from "@playwright/test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createMemoryRouter, RouterProvider } from "react-router";
import Orders from "../../app/routes/partner/orders";
import Processing from "../../app/routes/processing-office/desk";

test("customer reviews a submitted milestone with its revision and evidence", async ({page}) => {
  const router = createMemoryRouter([{path:"/",id:"orders",Component:Orders}], {
    hydrationData:{loaderData:{orders:{options:{requests:[],offers:[]},draftId:"draft",orders:[{
      id:"order",title:"Website delivery",provider:"QA provider",category:"digital",status:"accepted",mine:true,
      milestones:[{id:"milestone",label:"Homepage proof",due:"2027-01-01",revision:3,state:"submitted",
        history:[{revision:3,state:"submitted",note:"Homepage proof V2"}]}],
    }]}}},
  });
  try {
    await page.setContent(renderToStaticMarkup(createElement(RouterProvider,{router})));
    await expect(page.getByText("submitted · Homepage proof V2")).toBeVisible();
    await expect(page.getByRole("button",{name:"Accept milestone"})).toBeVisible();
    await expect(page.getByRole("button",{name:"Request correction"})).toBeVisible();
    await expect(page.locator('input[name="revision"]')).toHaveValue("3");
    await expect(page.getByRole("button",{name:"Record delivery"})).toHaveCount(0);
  } finally { router.dispose(); }
});

test("expired custody shows only the original holder's return action", async ({page}) => {
  const router = createMemoryRouter([{path:"/",id:"custody",Component:Processing}], {
    hydrationData:{loaderData:{custody:{sender:false,candidates:[],agreements:[],cases:[{
      id:"case",application:"application",status:"received",returnOnly:true,canReturn:true,due:"2026-12-01",
      mine:true,source:false,office:"QA office",licensedAgency:"QA agency",officer:"QA officer",history:[],
    }]}}},
  });
  try {
    await page.setContent(renderToStaticMarkup(createElement(RouterProvider,{router})));
    await expect(page.getByText(/assigned parties can complete the return/)).toBeVisible();
    await expect(page.getByRole("button",{name:"Record return offered"})).toBeVisible();
    await expect(page.getByRole("button")).toHaveCount(1);
  } finally { router.dispose(); }
});

test("a customer sees both prices and the revised deadline before accepting a change", async ({page}) => {
  const router=createMemoryRouter([{path:"/",id:"orders",Component:Orders}],{
    hydrationData:{loaderData:{orders:{options:{requests:[],offers:[]},draftId:"draft",orders:[{
      id:"order",title:"QA project",category:"digital",provider:"QA office",mine:true,status:"accepted",
      scope:"Original scope",amount:"100.00",currency:"USD",changes:[{id:"change",reason:"Extra design review",state:"pending",
        beforeScope:"Original scope",scope:"Revised design scope",beforePrice:"100.00",price:"120.75",currency:"USD",
        milestone:"Design proof",beforeDue:"2027-01-10",due:"2027-01-15",expires:"2027-01-05",mine:false}],
    }]}}},
  });
  try {
    await page.setViewportSize({width:390,height:844});
    await page.setContent(renderToStaticMarkup(createElement(RouterProvider,{router})));
    await expect(page.getByText("Previous total · USD 100.00")).toBeVisible();
    await expect(page.getByText("Proposed total · USD 120.75")).toBeVisible();
    await expect(page.getByText("Design proof · 2027-01-10 → 2027-01-15")).toBeVisible();
    await expect(page.getByRole("button",{name:"Accept revised terms"})).toBeVisible();
    await expect(page.getByRole("button",{name:"Decline change"})).toBeVisible();
    await expect(page.getByRole("button",{name:"Withdraw proposal"})).toHaveCount(0);
  } finally {router.dispose();}
});

test("traveler sees the supplier-issued segment and its booking reference",async({page})=>{
  const router=createMemoryRouter([{path:"/",id:"orders",Component:Orders}],{hydrationData:{loaderData:{orders:{
    orders:[{id:"order",category:"ticketing",title:"QA travel",status:"delivered",provider:"QA agency",mine:true}],
    options:{requests:[],offers:[]},draftId:"draft",itineraries:{order:{order:"order",required:true,segments:[{id:"segment",traveler:"Traveler A",
      supplier:"QA supplier",booking:"QA1234",ticket:"QA-TKT-001",flight:"ZZ123",origin:"DAC",destination:"JED",departs:"2099-01-01T04:00:00Z",arrives:"2099-01-01T10:00:00Z"}]}},
  }}}});
  try {
    await page.setContent(renderToStaticMarkup(createElement(RouterProvider,{router})));
    const itinerary=page.getByRole("region",{name:"Ticket itinerary"});
    await expect(itinerary.getByRole("heading",{name:"ZZ123 · DAC → JED"})).toBeVisible();
    await expect(itinerary.getByText("Booking reference · QA1234")).toBeVisible();
    await expect(itinerary.getByText("Ticket reference · QA-TKT-001")).toBeVisible();
    await expect(itinerary.getByRole("button")).toHaveCount(0);
  } finally {router.dispose();}
});
