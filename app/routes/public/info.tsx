import { Link, redirect, useLoaderData, type LoaderFunctionArgs } from "react-router";
import { pages, services } from "../../config/services";
import { marketFilters, marketPath, serviceImages } from "../../config/discovery";
export function loader({ params, request }: LoaderFunctionArgs) {
  const paramsInUrl = new URL(request.url).searchParams;
  const filters = marketFilters(paramsInUrl);
  const country = filters.get("country");
  const destination = country ? new URLSearchParams({ country }) : new URLSearchParams();
  const key = params.page ?? "";
  if (key === "help") return redirect("/support");
  if (key === "agency-join") return redirect("/organizations/register");
  if (key === "privacy-policy") return redirect("/privacy");
  if (key === "apply") {
    if (paramsInUrl.get("intent") === "status") return redirect("/track");
    const interest = paramsInUrl.get("interest");
    const preferred = services.find((service) => service.slug === (interest === "mobility" ? "ticketing" : interest));
    if (preferred) return redirect(marketPath("/" + preferred.slug, preferred.slug === "recruitment" ? filters : destination));
  }
  const service = services.find((s) => s.slug === key);
  if (service)
    return {
      image: serviceImages[service.slug],
      service: service.slug,
      back: marketPath("/services", filters),
      title: service.name,
      intro: service.description,
      links: [
        [
          service.slug === "recruitment" ? "Browse opportunities" : "Continue",
          marketPath(service.to, service.slug === "recruitment" ? filters : destination),
        ],
      ],
    };
  if (Object.hasOwn(pages, key)) {
    const page = pages[key];
    return {
      ...page,
      guide: key === "apply" || key === "support",
      journey: key === "how-it-works" ? {
        forAgency: paramsInUrl.get("tab") === "agency",
        filter: filters.toString(),
      } : null,
      links: page.links.map(([name, to]) => [name, to === "/jobs" ? marketPath(to, filters) : to]),
    };
  }
  throw new Response(null, { status: 404 });
}
export const meta = ({ data }: { data?: { title: string } }) => [
  { title: (data?.title ?? "Page") + " | PROBASH LINK" },
];
import { useLabel, useText } from "../../components/Language";
export default function Info() {
  const label = useLabel();
  const t = useText();
  const p = useLoaderData<typeof loader>();
  if ("journey" in p && p.journey) {
    return <PublicJourney forAgency={p.journey.forAgency} filter={p.journey.filter} />;
  }
  return (
    <section className="wrap page narrow">
      <Link className="back" to={"back" in p && p.back ? p.back : "/services"}>{label("← Service directory")}</Link>
      {"image" in p && typeof p.image === "string" && (
        <img
          className="serviceCover"
          src={"/images/" + p.image + ".webp"}
          alt=""
        />
      )}
      <h1>{label(p.title)}</h1>
      <p className="lead">{label(p.intro)}</p>
      <div className="linklist">
        {p.links.map(([name, to]) => (
          <Link to={to} key={to}>
            {label(name)} →
          </Link>
        ))}
      </div>
      {"guide" in p && p.guide && (
        <section className="publicProcess" aria-labelledby="public-process-title">
          <h2 id="public-process-title">{t("Before you apply", "আবেদনের আগে", "قبل التقديم")}</h2>
          <ol>
            <li><strong>{t("Find the right opening", "উপযুক্ত চাকরি খুঁজুন", "اعثر على الوظيفة المناسبة")}</strong><p>{t("Choose a destination and read the published duties and terms.", "গন্তব্য বেছে প্রকাশিত দায়িত্ব ও শর্ত পড়ুন।", "اختر الوجهة واقرأ المهام والشروط المنشورة.")}</p></li>
            <li><strong>{t("Check the agency", "এজেন্সি যাচাই করুন", "تحقق من الوكالة")}</strong><p><Link to="/directory?view=licences">{label("RL licence verification")}</Link></p></li>
            <li><strong>{t("Apply and track progress", "আবেদন ও অগ্রগতি দেখুন", "قدّم الطلب وتابع تقدمه")}</strong><p><Link to="/track">{label("Track an application")}</Link></p></li>
          </ol>
        </section>
      )}
      {"service" in p && p.service && (
        <section className="publicProcess" aria-labelledby="service-next-title">
          <h2 id="service-next-title">{t("What happens next", "এরপর কী হবে", "ماذا يحدث بعد ذلك")}</h2>
          <p>{p.service === "recruitment"
            ? t("Open a published role, review the responsible organization and apply from the vacancy page.", "প্রকাশিত পদ খুলুন, দায়িত্বপ্রাপ্ত প্রতিষ্ঠান যাচাই করে চাকরির পৃষ্ঠা থেকে আবেদন করুন।", "افتح إعلاناً منشوراً وراجع الجهة المسؤولة ثم قدّم من صفحة الوظيفة.")
            : t("Choose the service and review its terms. Sign in when the request needs a private workspace.", "সেবা বেছে শর্ত পড়ুন। ব্যক্তিগত কর্মক্ষেত্র প্রয়োজন হলে সাইন ইন করুন।", "اختر الخدمة وراجع شروطها. سجّل الدخول عندما يتطلب الطلب مساحة خاصة.")}</p>
          {p.service === "travel" && <p><Link to="/travel-packages">{label("Tour packages and itineraries")}</Link></p>}
          <Link to="/support">{label("Contact support")}</Link>
        </section>
      )}
    </section>
  );
}

function PublicJourney({ forAgency, filter }: { forAgency: boolean; filter: string }) {
  const label = useLabel();
  const t = useText();
  const filters = new URLSearchParams(filter);
  const steps = forAgency
    ? [
        [t("Introduce your agency", "প্রতিষ্ঠানের পরিচয় দিন", "عرّف بوكالتك"), t("Prepare the registered name, organization type and official office information.", "নিবন্ধিত নাম, প্রতিষ্ঠানের ধরন ও অফিসের তথ্য প্রস্তুত করুন।", "جهّز الاسم المسجّل ونوع المؤسسة وبيانات المكتب الرسمية."), "/organizations/register"],
        [t("Identify your services", "সেবার ধরন বাছুন", "حدّد خدماتك"), t("Review the destinations, work and services the organization is authorized to offer.", "প্রতিষ্ঠান যে দেশ, কাজ ও সেবা দেওয়ার অনুমতি পেয়েছে সেগুলো যাচাই করুন।", "راجع الوجهات والأعمال والخدمات التي تملك المؤسسة صلاحية تقديمها."), marketPath("/services", filters)],
        [t("Review the partnership process", "অংশীদারত্বের ধাপ দেখুন", "راجع خطوات الشراكة"), t("Submit official information for review before the organization can publish an offering.", "প্রতিষ্ঠান সেবা প্রকাশের আগে অনুমোদনের জন্য আনুষ্ঠানিক তথ্য জমা দিন।", "قدّم المعلومات الرسمية للمراجعة قبل أن تتمكن المؤسسة من نشر عرض."), "/partnership"],
      ]
    : [
        [t("Find a country and work", "দেশ ও কাজ খুঁজুন", "ابحث عن بلد وعمل"), t("Compare your preferred destinations with the openings that fit your skills.", "আপনার দক্ষতার সঙ্গে মেলে এমন চাকরি পছন্দের দেশগুলোর জন্য দেখুন।", "قارن وجهاتك المفضلة بالوظائف التي تناسب مهاراتك."), marketPath("/jobs", filters)],
        [t("Get to know the agency", "এজেন্সির তথ্য দেখুন", "تعرّف على الوكالة"), t("Check the published profile and verify the recruiting licence before sharing documents.", "নথি দেওয়ার আগে প্রকাশিত প্রোফাইল ও নিয়োগ লাইসেন্স যাচাই করুন।", "راجع الملف المنشور وتحقق من رخصة التوظيف قبل مشاركة المستندات."), marketPath("/directory", filters)],
        [t("Check before applying", "আবেদনের আগে যাচাই করুন", "تحقّق قبل التقديم"), t("Confirm the exact opening, written terms, total cost and how to apply.", "নির্দিষ্ট চাকরি, লিখিত শর্ত, মোট খরচ ও আবেদনের পদ্ধতি মিলিয়ে নিন।", "تحقّق من الوظيفة والشروط المكتوبة والتكلفة الإجمالية وطريقة التقديم."), "/terms"],
      ];
  const agencyFilters = new URLSearchParams(filters);
  agencyFilters.set("tab", "agency");
  return (
    <section className="wrap page publicJourney">
      <div className="profileBanner">
        <img src="/images/v1-market-guidance.webp" alt="" fetchPriority="high" />
        <div>
          <h1>{label("How it works")}</h1>
          <p>{t("Your next step, made clear.", "আপনার পরবর্তী পদক্ষেপ, সহজ করে জানুন।", "خطوتك التالية بوضوح.")}</p>
        </div>
      </div>
      <nav className="workPermitTabs" aria-label={t("Guidance for", "নির্দেশিকার ধরন", "دليل حسب الفئة")}>
        <Link to={marketPath("/how-it-works", filters)} aria-current={forAgency ? undefined : "page"} preventScrollReset>{t("For customers", "গ্রাহকদের জন্য", "للعملاء")}</Link>
        <Link to={marketPath("/how-it-works", agencyFilters)} aria-current={forAgency ? "page" : undefined} preventScrollReset>{t("For agencies", "এজেন্সির জন্য", "للوكالات")}</Link>
      </nav>
      <ol className="steps">
        {steps.map(([title, detail, path]) => <li className="card" key={title}><h2><Link to={path}>{title}</Link></h2><p>{detail}</p></li>)}
      </ol>
      <div className="cards publicJourneyNext">
        <section className="publicProcess">
          <h2>{t("Before you begin", "শুরু করার আগে", "قبل أن تبدأ")}</h2>
          <p>{forAgency
            ? t("Have the registration, authorized contact and service scope ready.", "নিবন্ধন, অনুমোদিত যোগাযোগ ও সেবার পরিধি প্রস্তুত রাখুন।", "جهّز التسجيل وبيانات الاتصال المعتمدة ونطاق الخدمات.")
            : t("Write down your preferred destination, work experience and the questions you need answered.", "আপনার পছন্দের দেশ, কাজের অভিজ্ঞতা ও জিজ্ঞাসা লিখে রাখুন।", "دوّن وجهتك المفضّلة وخبرتك المهنية والأسئلة التي تحتاج إلى إجابات عنها.")}</p>
        </section>
        <section className="publicProcess">
          <h2>{t("Your next step", "পরবর্তী পদক্ষেপ", "خطوتك التالية")}</h2>
          <div className="actions">
            {forAgency ? <Link className="button" to="/organizations/register">{label("Register an organization")}</Link> : <>
              <Link className="button" to={marketPath("/apply", filters)}>{label("Apply now")}</Link>
              <Link to="/track">{label("Track an application")}</Link>
            </>}
          </div>
        </section>
      </div>
      <section className="publicProcess">
        <h2>{t("Your questions answered", "আপনার প্রশ্নের উত্তর", "إجابات عن أسئلتك")}</h2>
        {forAgency
          ? <details><summary>{t("When will my agency profile appear?", "এজেন্সির প্রোফাইল কবে দেখা যাবে?", "متى يظهر ملف وكالتي؟")}</summary><p>{t("The directory displays approved, published profiles. The registration process includes a separate review.", "তালিকায় অনুমোদিত ও প্রকাশিত প্রোফাইল দেখা যায়। নিবন্ধনের পর আলাদা পর্যালোচনা হয়।", "يعرض الدليل الملفات المعتمدة والمنشورة. وتتضمن عملية التسجيل مراجعة مستقلة.")}</p></details>
          : <details><summary>{t("Where should I share documents?", "নথি কোথায় দেব?", "أين أشارك المستندات؟")}</summary><p>{t("Use your signed-in application workspace to share documents for an existing case.", "চলমান আবেদনের নথি দিতে সাইন ইন করে আপনার আবেদন কর্মক্ষেত্র ব্যবহার করুন।", "استخدم مساحة طلباتك بعد تسجيل الدخول لمشاركة مستندات طلب قائم.")}</p></details>}
        <p><Link to="/contact">{label("Contact support")}</Link></p>
      </section>
    </section>
  );
}
