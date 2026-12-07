import { Form, Link, useLoaderData, type LoaderFunctionArgs } from "react-router";
import { useLabel, useText } from "../../components/Language";
import { WorkTopics } from "../../components/MarketDiscovery";
import { destinations, workTopics } from "../../config/discovery";

const sections = ["overview", "preparation", "next"] as const;

type WorkTopicId = typeof workTopics[number]["id"];
const roleDetails: Record<WorkTopicId, readonly [string, string, string]> = {
  "coffee-shop-worker": ["Coffee preparation, counter service and cleaning the work area.", "কফি তৈরি, কাউন্টারে সেবা ও কাজের জায়গা পরিষ্কার রাখা।", "تحضير القهوة وخدمة الزبائن عند المنضدة وتنظيف مكان العمل."],
  "factory-worker": ["Production work can include packing, sorting and operating equipment after training.", "কারখানার কাজে মোড়কজাত করা, বাছাই করা ও প্রশিক্ষণের পর যন্ত্র চালানো থাকতে পারে।", "قد يشمل العمل التعبئة والفرز وتشغيل المعدات بعد التدريب."],
  "food-delivery-bike": ["Collect orders and deliver them by motorcycle. Confirm the required licence and who supplies the vehicle.", "অর্ডার সংগ্রহ করে মোটরসাইকেলে পৌঁছে দেওয়া। প্রয়োজনীয় লাইসেন্স ও যানবাহন কে দেবে তা যাচাই করুন।", "استلم الطلبات وسلّمها بالدراجة النارية. تحقّق من الرخصة المطلوبة ومن يوفر المركبة."],
  "food-delivery-car": ["Collect and deliver orders by car. Ask about the driving licence, route and vehicle arrangements.", "গাড়িতে অর্ডার সংগ্রহ ও পৌঁছে দেওয়া। ড্রাইভিং লাইসেন্স, রুট ও গাড়ির ব্যবস্থা সম্পর্কে জেনে নিন।", "استلم الطلبات وسلّمها بالسيارة. اسأل عن رخصة القيادة والمسار وترتيبات المركبة."],
  "indoor-cleaner": ["Clean indoor areas such as rooms and shared spaces. Ask which equipment, chemicals and protective gear are used.", "কক্ষ ও যৌথ ব্যবহারস্থল পরিষ্কার করা। ব্যবহৃত সরঞ্জাম, রাসায়নিক ও সুরক্ষা পোশাক সম্পর্কে জেনে নিন।", "نظّف الغرف والأماكن المشتركة. اسأل عن المعدات والمواد ووسائل الوقاية."],
  "residential-hotel": ["Hotel work may involve housekeeping, preparing rooms and helping guests with everyday requests.", "হোটেলের কাজে কক্ষ পরিচর্যা, কক্ষ প্রস্তুত করা ও অতিথিদের দৈনন্দিন প্রয়োজন মেটাতে সহায়তা থাকতে পারে।", "قد يشمل العمل تجهيز الغرف وتنظيفها ومساعدة النزلاء في طلباتهم اليومية."],
  "restaurant-worker": ["Restaurant duties may involve serving customers, supporting kitchen staff and keeping workstations clean.", "রেস্তোরাঁর কাজে অতিথি সেবা, রান্নাঘরে সহায়তা ও কাজের জায়গা পরিষ্কার রাখা থাকতে পারে।", "قد تشمل المهام خدمة الزبائن ومساعدة المطبخ وتنظيف محطات العمل."],
  "warehouse-worker": ["Receive, sort, store and prepare goods for dispatch. Ask about equipment and lifting procedures.", "পণ্য গ্রহণ, বাছাই, সংরক্ষণ ও পাঠানোর জন্য প্রস্তুত করা। সরঞ্জাম ও পণ্য তোলার নিয়ম সম্পর্কে জেনে নিন।", "استلم البضائع وفرزها وخزّنها وجهّزها للإرسال. اسأل عن المعدات وإجراءات الرفع."],
};

export function loader({ request, params }: LoaderFunctionArgs) {
  const query = new URL(request.url).searchParams;
  const country = destinations.find((item) => item.id === query.get("country"));
  const topic = workTopics.find((item) => item.id === params.topic);
  if (params.topic && !topic) throw new Response(null, { status: 404 });
  const selected = sections.find((section) => section === query.get("tab")) ?? "overview";
  const filters = new URLSearchParams();
  if (country) filters.set("country", country.id);
  for (const key of ["agency", "profession", "q"]) {
    const value = query.get(key)?.trim();
    if (value && value.length <= 180) filters.set(key, value);
  }
  return { country, topic: topic && { id: topic.id, title: topic.title, image: topic.image }, selected, filters: filters.toString() };
}

export const meta = ({ data }: { data?: ReturnType<typeof loader> }) => [
  { title: (data?.topic?.title[0] ?? "Work permits") + " | PROBASH LINK" },
];

export default function WorkPermits() {
  const t = useText();
  const label = useLabel();
  const { topic, country, selected, filters } = useLoaderData<typeof loader>();
  const query = new URLSearchParams(filters);
  if (topic) query.set("work", topic.id);
  const openings = { pathname: "/jobs", search: query.toString() };
  const description = topic ? roleDetails[topic.id] : null;
  const tabs = [
    t("Overview", "কাজের পরিচিতি", "نظرة عامة"),
    t("Preparation", "প্রস্তুতি", "الاستعداد"),
    t("Next steps", "যেভাবে এগোবেন", "الخطوات التالية"),
  ];
  return (
    <section className="wrap page workPermitGuide">
      {topic && <Link className="back" to={{ pathname: "/work-permits", search: filters }}>
        ← {label("Work permits")}
      </Link>}
      <div className="workPermitBanner">
        <div>
          <p className="workPermitKicker">{t("Work information", "কাজের তথ্য", "معلومات العمل")}</p>
          <h1>{topic ? t(topic.title[0], topic.title[1], topic.title[2]) : label("Work permits")}</h1>
          {country && <Link to={"/countries/" + country.id}>{label(country.name)}</Link>}
          <p>{t(
            "Review the work, prepare questions and find published openings.",
            "কাজের ধরন জানুন, প্রশ্ন প্রস্তুত করুন এবং প্রকাশিত চাকরি দেখুন।",
            "تعرّف على العمل، وجهّز أسئلتك، واطّلع على الوظائف المنشورة.",
          )}</p>
        </div>
        {(topic || country) && <img src={"/images/" + (topic?.image ?? country?.image) + ".webp"} alt="" width="640" height="420" />}
      </div>
      {!topic && <Form method="get" className="permitCountryFilter" key={filters}>
        <label>
          {t("Choose a destination", "গন্তব্য বেছে নিন", "اختر الوجهة")}
          <select name="country" defaultValue={country?.id ?? ""}>
            <option value="">{label("All destinations")}</option>
            {destinations.map((destination) => <option key={destination.id} value={destination.id}>{label(destination.name)}</option>)}
          </select>
        </label>
        {[...new URLSearchParams(filters)].filter(([key]) => key !== "country").map(([key, value]) => (
          <input key={key} type="hidden" name={key} value={value} />
        ))}
        <button type="submit">{t("Show work guides", "কাজের নির্দেশিকা দেখুন", "عرض أدلة العمل")}</button>
      </Form>}
      {topic && (
        <>
          <nav className="workPermitTabs" aria-label={t("Guide sections", "নির্দেশিকার অংশ", "أقسام الدليل")}>
            {sections.map((section, index) => {
              const view = new URLSearchParams(filters);
              if (section !== "overview") view.set("tab", section);
              return <Link key={section} to={{ search: view.toString() }} preventScrollReset
                aria-current={selected === section ? "page" : undefined}>{tabs[index]}</Link>;
            })}
          </nav>
          <article className="workPermitNotes">
            {selected === "overview" && <>
              <h2>{tabs[0]}</h2>
              {description && <p>{t(...description)}</p>}
              <p>{t("Ask the agency about the specific duties, working hours, location and skills required.", "কাজের দায়িত্ব, কর্মঘণ্টা, কর্মস্থল ও প্রয়োজনীয় দক্ষতা এজেন্সির কাছে জেনে নিন।", "اسأل الوكالة عن المهام وساعات العمل ومكانه والمهارات المطلوبة.")}</p>
              <p>{t("Open a published vacancy to see its own terms and application form.", "চাকরির শর্ত ও আবেদনপত্র দেখতে প্রকাশিত বিজ্ঞপ্তিটি খুলুন।", "افتح إعلاناً منشوراً للاطلاع على شروطه ونموذج التقديم.")}</p>
            </>}
            {selected === "preparation" && <>
              <h2>{tabs[1]}</h2>
              <ol>
                <li>{t("Write down previous work, skills and relevant training.", "আগের কাজ, দক্ষতা ও প্রাসঙ্গিক প্রশিক্ষণের তালিকা করুন।", "دوّن أعمالك السابقة ومهاراتك وتدريبك ذي الصلة.")}</li>
                <li>{t("Ask which documents are required for the vacancy and destination.", "বিজ্ঞপ্তি ও গন্তব্যের জন্য কোন নথি লাগবে জেনে নিন।", "اسأل عن المستندات المطلوبة للوظيفة والوجهة.")}</li>
                <li>{t("List your questions about duties, timing, costs and written terms.", "দায়িত্ব, সময়সীমা, খরচ ও লিখিত শর্ত নিয়ে প্রশ্ন লিখে রাখুন।", "أعد أسئلة عن المهام والمواعيد والتكاليف والشروط المكتوبة.")}</li>
              </ol>
            </>}
            {selected === "next" && <>
              <h2>{tabs[2]}</h2>
              <p>{t("Check the agency’s registration, written terms and costs before applying or paying.", "আবেদন বা অর্থ প্রদানের আগে এজেন্সির নিবন্ধন, লিখিত শর্ত ও খরচ যাচাই করুন।", "تحقق من تسجيل الوكالة والشروط المكتوبة والتكاليف قبل التقديم أو الدفع.")}</p>
              <Link to="/directory">{label("Agency directory")}</Link>
            </>}
          </article>
        </>
      )}
      <div className="actions">
        <Link to={openings} className="button">{label("Browse opportunities")}</Link>
        <Link to="/track/cases">{label("My employment cases")}</Link>
      </div>
      {!topic && <section aria-labelledby="permit-work-topics">
        <h2 id="permit-work-topics">{t("Types of work", "কাজের ধরন", "أنواع العمل")}</h2>
        <WorkTopics guides params={new URLSearchParams(filters)} />
      </section>}
    </section>
  );
}
