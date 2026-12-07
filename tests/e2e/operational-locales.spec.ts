import { test, expect } from "@playwright/test";
import { createElement, type ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createMemoryRouter, RouterProvider } from "react-router";
import { Language } from "../../app/components/Language";
import Documents from "../../app/routes/client/documents";
import Activation from "../../app/routes/organization/activation";
import EmploymentReview from "../../app/routes/organization/employment-review";
import { MarketplaceInvoice } from "../../app/components/MarketplaceInvoice";

function renderDesk(Component: ComponentType, model: unknown, locale: "ar" | "bn", message?: string) {
  const router = createMemoryRouter([{ id: "desk", path: "/", Component }], {
    hydrationData: { loaderData: { desk: model }, actionData: message ? { desk: { message } } : undefined },
  });
  try {
    return renderToStaticMarkup(createElement(Language.Provider, { value: locale }, createElement(RouterProvider, { router })));
  } finally { router.dispose(); }
}
function Invoice() {
  return createElement(MarketplaceInvoice, {attempt:"qa", row: {
    order:"QA-27", title:"Travel", scope:"QA itinerary", currency:"USD", total:"45.99", agreement:"QA-42",
    invoice:"QA-51", supplier:"QA supplier", bill:"QA-17", due:"30.15", version:"V3",
    receipt:null, status:"pending", mayEnter:true, policies:[],
  }});
}
for (const [locale, upload, invalid, verify, failure, remedy, proposal, refund, remit] of [
  ["bn","নথি আপলোড করুন","ফাইলের আকার সঠিক নয়।","হিসাব বিভাগের পক্ষে রসিদ যাচাই করুন","ব্যর্থ কর্মসংস্থান","ক্ষতিপূরণ","নিষ্পত্তির প্রস্তাব দিন","অর্থ ফেরত","পোস্টিংয়ের জন্য অর্থ প্রেরণ নথিভুক্ত করুন"],
  ["ar","ارفع المستند","حجم الملف غير صالح.","تحقّق من الإيصال بصلاحية الحسابات","تعثّر التوظيف","تعويض","اقترح تسوية","ردّ المبلغ","سجّل الحوالة للترحيل"],
] as const) {
  test(`document, medical, employment and remittance decisions in ${locale}`, async ({ page }) => {
    await page.setViewportSize({width:390,height:844});
    await page.setContent(renderDesk(Documents, {files:[],page:1,hasNext:false}, locale, "Invalid file size."));
    await expect(page.getByRole("button",{name:upload})).toBeVisible();
    await expect(page.getByRole("status")).toContainText(invalid);
    await expect(page.locator('input[name="file"]')).toHaveAttribute("accept","application/pdf,image/jpeg,image/png");

    await page.setContent(renderDesk(Activation, {org:"qa",files:[{id:"qa",agency:"QA agency",title:"QA intake",
      status:"entered",action:"accounts",currency:"SAR",amount:"50.25",version:"V3",officers:[]}]}, locale));
    await expect(page.getByRole("button",{name:verify})).toBeVisible();
    await expect(page.locator('input[name="step"]')).toHaveValue("accounts");
    await expect(page.getByText(/SAR 50\.25/)).toBeVisible();

    await page.setContent(renderDesk(EmploymentReview, {review:{state:"failed",employment:"failed",caseStatus:"open",
      remedy:"compensation",revision:2,actions:["propose"]}}, locale));
    await expect(page.getByText(failure,{exact:false}).first()).toBeVisible();
    await expect(page.getByText(remedy,{exact:false}).first()).toBeVisible();
    await page.locator("summary").filter({hasText:proposal}).click();
    await page.locator('select[name="remedy"]').selectOption({label:refund});
    await expect(page.locator('select[name="remedy"]')).toHaveValue("refund");
    await expect(page.locator('input[name="operation"]')).toHaveValue("propose");

    await page.setContent(renderDesk(Invoice, {}, locale));
    await expect(page.getByRole("button",{name:remit})).toBeVisible();
    await expect(page.getByText("USD 30.15 · V3")).toBeVisible();
    await expect(page.locator('input[name="intent"]')).toHaveValue("marketplace_remit");
  });
}
