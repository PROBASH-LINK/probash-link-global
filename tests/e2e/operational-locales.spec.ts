import { test, expect } from "@playwright/test";
import { createElement, type ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createMemoryRouter, RouterProvider } from "react-router";
import { Language } from "../../app/components/Language";
import Departures from "../../app/routes/organization/departures";
import Processing from "../../app/routes/processing-office/desk";
import Orders from "../../app/routes/partner/orders";
import ClientCases from "../../app/routes/client/cases";
import Workspace from "../../app/routes/organization/workspace";
import Track from "../../app/routes/client/track";
import FeePolicies from "../../app/routes/executive/fee-policies";
import Training from "../../app/routes/organization/training";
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

for (const [locale, closed, milestone, assigned, pending] of [
  ["bn", "নিষ্পত্তির মাধ্যমে সমাপ্ত", "নিয়োগকর্তার কাছে হস্তান্তর", "দায়িত্ব দেওয়া হয়েছে", "অপেক্ষমাণ"],
  ["ar", "أُغلق بعد التسوية", "التسليم إلى صاحب العمل", "تم الإسناد", "قيد الانتظار"],
] as const) {
  test(`populated workflow states and submitted values in ${locale}`, async ({ page }) => {
    await page.setContent(renderDesk(ClientCases, {
      reviewIds: [], reports: [], attempt: "QA", options: [{item: "open-case-qa", milestone: "employer_handover"}],
      cases: [{id: "case-qa", title: "QA case", status: "closed_with_resolution", disputes: [], stages: []},
        {id: "open-case-qa", title: "QA arrival", status: "active", disputes: [], stages: []}],
    }, locale));
    await expect(page.getByText(closed, {exact:true})).toBeVisible();
    const select = page.locator('select[name="milestone"]');
    await select.selectOption({label: milestone});
    await expect(select).toHaveValue("employer_handover");

    await page.setContent(renderDesk(Training, {org:"qa",desk:{assign:false,learners:[],tasks:[
      {id:"training-qa",course:"QA course",name:"QA learner",due:"2027-01-01",state:"assigned",submit:true,revision:1},
    ]}}, locale));
    await expect(page.getByText(assigned, {exact:false})).toBeVisible();
    await expect(page.locator('button[name="operation"]')).toHaveAttribute("value", "submit");

    await page.setContent(renderDesk(FeePolicies, {attempt:"qa",desk:{policies:[],proposals:[
      {id:"fee-qa",book:"subscription",label:"QA rate",version:"QA1",currency:"SAR",amount:"70.25",
       state:"pending",proof:"QA evidence",start:"2027-01-01",end:"2027-02-01",review:true},
    ]}}, locale));
    await expect(page.getByText(pending,{exact:false})).toBeVisible();
    await expect(page.getByRole("heading", {name:/QA rate.*SAR 70\.25/})).toBeVisible();
    await expect(page.locator('button[value="approved"]')).toBeVisible();
    await expect(page.locator('input[name="id"]')).toHaveValue("fee-qa");
  });
}

for (const [locale, reissued, received, departed] of [
  ["bn", "পুনরায় ইস্যু করা হয়েছে", "গৃহীত হয়েছে", "যাত্রা শুরু হয়েছে"],
  ["ar", "أُعيد الإصدار", "تم الاستلام", "تمت المغادرة"],
] as const) {
  test(`supplier, custody officer and receiving representative states in ${locale}`, async ({page}) => {
    await page.setContent(renderDesk(Orders, {
      org:"qa-provider", draftId:"qa", options:{requests:[],offers:[]},
      orders:[{id:"qa-order",category:"ticketing",provider:"QA supplier",title:"QA itinerary",scope:"QA contract terms",
        status:"accepted",mine:false,currency:"SAR",amount:"143.75"}],
      itineraries:{"qa-order":{order:"qa-order",required:true,segments:[{
        id:"qa-segment",state:"reissued",traveler:"QA traveler",supplier:"QA supplier",booking:"QA1234",
        ticket:"QA-TICKET-2",flight:"QA20",origin:"DAC",destination:"JED",
        departs:"2027-02-01T08:00:00Z",arrives:"2027-02-01T15:00:00Z",
      }]}},
    }, locale));
    await expect(page.getByText(/QA contract terms · SAR 143\.75/)).toBeVisible();
    await expect(page.getByText(reissued, {exact:false})).toBeVisible();
    await expect(page.getByText(/QA-TICKET-2/)).toBeVisible();

    await page.setContent(renderDesk(Processing, {sender:false,cases:[{
      id:"qa-custody", office:"QA office", application:"qa-application", mine:true, source:false, status:"received",
      history:[{status:"received",receipt:"QA-HANDOVER",at:"2027-02-01"}],
    }]}, locale));
    await expect(page.getByRole("listitem").filter({hasText:"QA-HANDOVER"})).toContainText(received);
    await expect(page.locator('input[name="next"]')).toHaveValue("return_offered");

    await page.setContent(renderDesk(Departures, {org:"qa",legs:[{
      item:"qa-case", step:1, leg:"qa-leg", label:"QA receiving", number:"QA20", origin:"DAC", destination:"JED",
      state:"departed", mine:true, contact:true, released:true, receiverRequired:true, cardVerified:true,
    }]}, locale));
    await expect(page.getByText(departed, {exact:false})).toBeVisible();
    await expect(page.locator('button[value="receive"]')).toBeVisible();
    await expect(page.locator('button[value="depart"]')).toHaveCount(0);
  });
}


test("workspace cards follow the supplied permissions and tracking uses the owner's record", async ({ page }) => {
  const scope = { executive: false, organizations: [{ id: "qa-org", name: "QA office" }] };
  const model = { scope, access: {}, org: "qa-org", reviews: [], reviewAccess: false };
  await page.setContent(renderDesk(Workspace, model, "bn"));
  await expect(page.locator(".workspaceSummary strong")).toHaveText("1");
  await expect(page.locator("#workspace-operations, #workspace-staff")).toHaveCount(0);
  await expect(page.locator('a[href="#application-reviews"], a[href$="/finance"], a[href="/executive"]')).toHaveCount(0);
  await page.setContent(renderDesk(Workspace, { ...model, access: { finance: true }, reviewAccess: true, reviews: [
    { id: "a", kind: "application", status: "under_review", title: "QA review" },
    { id: "b", kind: "application", status: "shortlisted", title: "QA processed" },
  ] }, "ar"));
  await expect(page.locator('.workspaceSummary a[href="#application-reviews"] strong')).toHaveText("1");
  const operations = page.getByRole("region", { name: "عمليات المؤسسة" });
  await expect(operations.locator('a[href="/organization/qa-org/finance"]')).toBeVisible();
  await expect(page.locator("#workspace-staff")).toHaveCount(0);
  await page.setContent(renderDesk(Track, { rows: [
    { id: "qa-record", kind: "application", title: "QA role", status: "submitted", created_at: "2026-01-02T12:00:00Z" }
  ], activation: false }, "bn"));
  await expect(page.locator(".trackingRecords time")).toHaveText("2026-01-02");
  await expect(page.locator('.trackingRecords a[href="/track/documents/qa-record"]')).toBeVisible();
});
