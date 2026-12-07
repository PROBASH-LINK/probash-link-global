import { expect, test } from "@playwright/test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createMemoryRouter, RouterProvider } from "react-router";
import { Language } from "../../app/components/Language";
import Subscriptions from "../../app/routes/organization/subscriptions";
import Orders from "../../app/routes/partner/orders";
import Finance from "../../app/routes/organization/finance";

const discount = { gross: "100.00", deduction: "12.75", net: "87.25", from: "2026-12-01", until: "2027-02-01",
  authority: "QA signed terms", decision: "approved", customer: null, review: false, consent: true };
const terms = { id: "fixture", organization: "QA agency", offer: "Monthly plan", amount: "100.00", currency: "USD",
  modules: ["M05"], version: "1", period: "monthly", state: "requested", agreement: "QA agreement", discount };
for (const [locale, subscription, acceptance, provider, finance, empty] of [
  ["bn", "সাবস্ক্রিপশন ব্যবস্থাপনা", "ছাড়ের পর মূল্য গ্রহণ করুন", "সেবাদাতার অর্ডার", "আর্থিক খতিয়ান", "খতিয়ানে কোনো এন্ট্রি নেই।"],
  ["ar", "إدارة الاشتراك", "اقبل السعر بعد الخصم", "طلبات مقدم الخدمة", "دفتر الحسابات", "لا توجد قيود في الدفتر."],
] as const) {
  test(`commercial desks render ${locale} and preserve consent values`, async ({ page }) => {
    await page.setViewportSize({width: 390, height: 844});
    for (const [Component, model, title] of [
      [Subscriptions, {desk: {executive:false, request:true, offers:[], drafts:[], requests:[terms]}, target:"fixture"}, subscription],
      [Orders, {org:"fixture", orders:[], options:{requests:[],offers:[]},draftId:"fixture"}, provider],
      [Finance, {desk:{entry:false,approve:false,reconcile:false,entries:[],policies:[]},summary:[],fees:[],settlements:[],key:"fixture"}, finance],
    ] as const) {
      const router = createMemoryRouter([{id:"fixture",path:"/",Component}], {hydrationData:{loaderData:{fixture:model}}});
      try {
        await page.setContent(renderToStaticMarkup(createElement(Language.Provider,{value:locale},createElement(RouterProvider,{router}))));
        await expect(page.getByRole("heading",{name:title,exact:true})).toBeVisible();
        if (Component === Subscriptions) {
          await expect(page.getByRole("button",{name:acceptance})).toHaveAttribute("value","accept");
          await expect(page.getByText(/USD 87\.25/).first()).toBeVisible();
        }
        if (Component === Finance) await expect(page.getByText(empty)).toBeVisible();
      } finally { router.dispose(); }
    }
  });
}
