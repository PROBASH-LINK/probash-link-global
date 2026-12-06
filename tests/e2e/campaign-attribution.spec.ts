import { test, expect } from "@playwright/test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createMemoryRouter, RouterProvider } from "react-router";
import Campaigns from "../../app/routes/organization/campaigns";

test("campaign report keeps currencies and historical routing versions separate on mobile",async({page})=>{
  const policy={id:"policy",code:"QA-AD",version:1,destination:"QA destination",channel:"web",mandate:"QA mandate",current:false,route:true,leads:2,
    metrics:[{currency:"BDT",spend:"10.00",conversions:0,revenue:"0.00",supplier:"0.00",roi:"-100.00"},
      {currency:"USD",spend:"5.00",conversions:1,revenue:"45.00",supplier:"30.00",roi:"200.00"}]};
  const router=createMemoryRouter([{path:"/",id:"campaign",Component:Campaigns}],{hydrationData:{loaderData:{campaign:{
    org:"fixture",attempt:"fixture",desk:{policies:[policy],destinations:[],spend:false,convert:false,leads:[],invoices:[]},
  }}}});
  try{
    await page.setViewportSize({width:390,height:844});await page.setContent(renderToStaticMarkup(createElement(RouterProvider,{router})));
    await expect(page.getByRole("region",{name:"Campaign return in USD"}).getByText("200.00%")).toBeVisible();
    await expect(page.getByRole("region",{name:"Campaign return in BDT"}).getByText("-100.00%")).toBeVisible();
    await expect(page.getByText("Historical · web · QA destination")).toBeVisible();
    await expect(page.getByText("Route campaign enquiry")).toHaveCount(0);
  }finally{router.dispose();}
});
