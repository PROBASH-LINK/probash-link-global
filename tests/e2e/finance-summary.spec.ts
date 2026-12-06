import {test,expect} from "@playwright/test";
import {createElement} from "react";
import {renderToStaticMarkup} from "react-dom/server";
import {createMemoryRouter,RouterProvider} from "react-router";
import Finance from "../../app/routes/organization/finance";
import {financeBookSummary} from "../../app/core/finance-summary";

test("finance staff can distinguish posted and reconciled amounts on a phone",async({page})=>{
  const summary=financeBookSummary([{book:"partner",currency:"USD",amount:"42.35",posted:true,reconciled:false},
    {book:"partner",currency:"USD",amount:"-10.00",posted:true,reconciled:true}]);
  const router=createMemoryRouter([{path:"/",id:"finance",Component:Finance}],{hydrationData:{loaderData:{finance:{
    desk:{entry:false,approve:false,reconcile:false,entries:[],policies:[]},summary,fees:[],settlements:[],key:"fixture",
  }}}});
  try {
    await page.setViewportSize({width:390,height:844});
    await page.setContent(renderToStaticMarkup(createElement(RouterProvider,{router})));
    const books=page.getByRole("region",{name:"Book balances"});
    await expect(books.getByRole("heading",{name:"partner · USD"})).toBeVisible();
    await expect(books.getByText("42.35 · 1 entry")).toBeVisible();
    await expect(books.getByText("-10.00 · 1 entry")).toBeVisible();
  } finally {router.dispose();}
});
