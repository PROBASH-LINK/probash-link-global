import { Link, useLoaderData, type LoaderFunctionArgs } from "react-router";
import { useLabel, useText } from "../../components/Language";
import { WorkTopics } from "../../components/MarketDiscovery";
import { destinations, workTopics } from "../../config/discovery";

const sections = ["overview", "preparation", "next"] as const;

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
