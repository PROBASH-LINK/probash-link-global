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
