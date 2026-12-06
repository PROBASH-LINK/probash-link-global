import { expect, test } from "@playwright/test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createMemoryRouter, RouterProvider } from "react-router";
import Payroll from "../../app/routes/organization/payroll";

test("employee mobile statement shows approved gross components and hides review actions", async ({page}) => {
  const statement = {id:"qa",employee:"QA employee",starts:"2026-10-01",ends:"2026-10-01",currency:"USD",base:"96.00",overtime:"60.00",
    overtimeSeconds:"10800",gross:"156.00",decision:"approved",reference:"QA attendance",proof:"QA independent review",review:false};
  const router=createMemoryRouter([{path:"/",id:"payroll",Component:Payroll}],{hydrationData:{loaderData:{
    payroll:{desk:{terms:[],statements:[statement]},org:"qa-org",attempt:"test"}}}});
  try {
    await page.setViewportSize({width:390,height:844});
    await page.setContent(renderToStaticMarkup(createElement(RouterProvider,{router})));
    await expect(page.getByText("Base · USD 96.00")).toBeVisible();
    await expect(page.getByText("Overtime · 180 minutes · USD 60.00")).toBeVisible();
    await expect(page.getByText("Gross pay · USD 156.00")).toBeVisible();
    await expect(page.getByRole("button",{name:"Approve gross pay"})).toHaveCount(0);
  } finally {router.dispose();}
});
