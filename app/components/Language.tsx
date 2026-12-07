import { createContext, useContext } from "react";
import type { Locale } from "../config/presentation";
export const Language = createContext<Locale>("en");
export function useText() {
  const lang = useContext(Language);
  return (en: string, bn: string, ar: string) =>
    lang === "ar" ? ar : lang === "bn" ? bn : en;
}

const translations: Record<string, readonly [string, string]> = {
  "Service directory": ["সেবা তালিকা", "دليل الخدمات"],
  "How can we help?": ["কোন সেবাটি প্রয়োজন?", "كيف يمكننا مساعدتك؟"],
  "Explore destinations": ["গন্তব্য বেছে নিন", "استكشف الوجهات"],
  "Work & skills": ["কাজ ও দক্ষতা", "العمل والمهارات"],
  "Published opportunities": ["প্রকাশিত সুযোগ", "الفرص المنشورة"],
  "Medical & departure": ["মেডিকেল ও যাত্রা", "الفحص الطبي والمغادرة"],
  "Applicant guide": ["আবেদনকারীর নির্দেশিকা", "دليل المتقدم"],
  "From an opening to an application": [
    "চাকরির বিজ্ঞপ্তি থেকে আবেদন",
    "من الإعلان إلى تقديم الطلب",
  ],
  "Before you commit": ["সিদ্ধান্ত নেওয়ার আগে", "قبل الالتزام"],
  "Overseas recruitment": ["বিদেশে নিয়োগ", "التوظيف في الخارج"],
  "Travel & tours": ["ভ্রমণ ও ট্যুর", "السفر والجولات"],
  "Air tickets": ["বিমান টিকিট", "تذاكر الطيران"],
  "Hajj & Umrah": ["হজ ও উমরাহ", "الحج والعمرة"],
  "Digital services": ["ডিজিটাল সেবা", "الخدمات الرقمية"],
  "Business partnerships": ["ব্যবসায়িক অংশীদারত্ব", "الشراكات التجارية"],
  "Work abroad": ["বিদেশে কাজ", "العمل في الخارج"],
  "Travel services": ["ভ্রমণসেবা", "خدمات السفر"],
  Pilgrimage: ["তীর্থযাত্রা", "رحلات الحج والعمرة"],
  "Business services": ["ব্যবসায়িক সেবা", "خدمات الأعمال"],
  "Country directory": ["দেশের তালিকা", "دليل الدول"],
  "Profession directory": ["পেশার তালিকা", "دليل المهن"],
  "Country report": ["দেশভিত্তিক প্রতিবেদন", "تقرير الدولة"],
  "Openings by profession": ["পেশাভিত্তিক সুযোগ", "الوظائف حسب المهنة"],
  "Saudi Arabia": ["সৌদি আরব", "السعودية"],
  "United Arab Emirates": ["সংযুক্ত আরব আমিরাত", "الإمارات العربية المتحدة"],
  Qatar: ["কাতার", "قطر"],
  Malaysia: ["মালয়েশিয়া", "ماليزيا"],
  Driving: ["গাড়ি চালনা", "القيادة"],
  Construction: ["নির্মাণ", "البناء"],
  Hospitality: ["আতিথেয়তা", "الضيافة"],
  "Overseas jobs": ["বিদেশে চাকরি", "وظائف الخارج"],
  "Corporate careers": ["কর্পোরেট চাকরি", "الوظائف المؤسسية"],
  "Opportunity directory": ["চাকরির তালিকা", "دليل الفرص"],
  "No published vacancies.": [
    "প্রকাশিত কোনো নিয়োগ বিজ্ঞপ্তি নেই।",
    "لا توجد وظائف منشورة.",
  ],
  "Local development catalogue · Synthetic vacancies": [
    "ডেভ ক্যাটালগ · পরীক্ষামূলক নিয়োগ বিজ্ঞপ্তি",
    "دليل التطوير المحلي · وظائف تجريبية",
  ],
  "View opportunity →": ["বিজ্ঞপ্তি দেখুন →", "عرض الفرصة ←"],
  "View service →": ["সেবা দেখুন →", "عرض الخدمة ←"],
  "Agency directory": ["এজেন্সি তালিকা", "دليل الوكالات"],
  "Search agencies": ["এজেন্সি খুঁজুন", "البحث عن الوكالات"],
  "Executive workspace": ["নির্বাহী কর্মক্ষেত্র", "مساحة الإدارة التنفيذية"],
  "Management & intelligence": ["ব্যবস্থাপনা ও বিশ্লেষণ", "الإدارة والتحليلات"],
  "Operating overview": ["কার্যক্রমের সারসংক্ষেপ", "نظرة عامة على العمليات"],
  "Daily planner": ["দৈনিক পরিকল্পনা", "المخطط اليومي"],
  "Learning journal": ["শেখার খাতা", "سجل التعلم"],
  "Learning academy": ["প্রশিক্ষণ একাডেমি", "أكاديمية التعلم"],
  Governance: ["অনুমোদন ও পরিচালনা", "الحوكمة"],
  Overview: ["সারসংক্ষেপ", "نظرة عامة"],
  "Organization portfolio": ["প্রতিষ্ঠানসমূহ", "محفظة المؤسسات"],
  "Country and profession demand": [
    "দেশ ও পেশাভিত্তিক চাহিদা",
    "الطلب حسب الدولة والمهنة",
  ],
  Organizations: ["প্রতিষ্ঠান", "المؤسسات"],
  "Pending proposals": ["অপেক্ষমাণ প্রস্তাব", "المقترحات المعلقة"],
  "Available for your approval": ["আপনার অনুমোদনের অপেক্ষায়", "بانتظار موافقتك"],
  "Application tracking": ["আবেদনের অগ্রগতি", "تتبع الطلب"],
  "Document and receipt verification": [
    "নথি ও রসিদ যাচাই",
    "التحقق من المستندات والإيصالات",
  ],
  "Work permits": ["ওয়ার্ক পারমিট", "تصاريح العمل"],
  "Explore overseas openings, application requirements and the steps before departure.":
    [
      "বিদেশে প্রকাশিত চাকরি, আবেদনের শর্ত ও যাত্রার ধাপ দেখুন।",
      "اطلع على الوظائف في الخارج وشروط التقديم وخطوات ما قبل السفر.",
    ],
  "Request an itinerary, travel dates and a quotation for your group.": [
    "আপনার দলের ভ্রমণসূচি, তারিখ ও মূল্যপ্রস্তাব চান।",
    "اطلب برنامج رحلة ومواعيد وعرض سعر لمجموعتك.",
  ],
  "Request a flight quotation or assistance with an existing booking.": [
    "বিমান ভাড়ার প্রস্তাব বা আগের বুকিংয়ে সহায়তা চান।",
    "اطلب عرض سعر لتذكرة أو مساعدة بخصوص حجز قائم.",
  ],
  "Enquire about pilgrimage packages, group arrangements and operator availability.":
    [
      "হজ ও উমরাহ প্যাকেজ, দলীয় আয়োজন এবং অপারেটরের প্রাপ্যতা জানুন।",
      "استفسر عن باقات الحج والعمرة وترتيبات المجموعات وتوفر المنظمين.",
    ],
  "Request branding, website development and business software services.": [
    "ব্র্যান্ডিং, ওয়েবসাইট ও ব্যবসায়িক সফটওয়্যার সেবার অনুরোধ করুন।",
    "اطلب خدمات الهوية التجارية والمواقع وبرامج الأعمال.",
  ],
  "Discuss an agency partnership, processing agreement or service package.": [
    "এজেন্সি অংশীদারত্ব, প্রসেসিং চুক্তি বা সেবা প্যাকেজ নিয়ে আলোচনা করুন।",
    "ناقش شراكة وكالة أو اتفاقية معالجة أو باقة خدمات.",
  ],
  "Client records": ["গ্রাহকের রেকর্ড", "سجلات العميل"],
  "Sign in to check a reference against your own records.": [
    "নিজের রেকর্ডের সঙ্গে রেফারেন্স মেলাতে সাইন ইন করুন।",
    "سجّل الدخول لمطابقة المرجع مع سجلاتك.",
  ],
  "Receipt or invoice": ["রসিদ বা ইনভয়েস", "إيصال أو فاتورة"],
  "Recorded reference": ["রেকর্ডের রেফারেন্স", "المرجع المسجل"],
  "Check reference": ["রেফারেন্স যাচাই করুন", "تحقق من المرجع"],
  "Document version": ["নথির সংস্করণ", "نسخة المستند"],
  "Application ID": ["আবেদনের আইডি", "معرّف الطلب"],
  "Stored filename": ["সংরক্ষিত ফাইলের নাম", "اسم الملف المحفوظ"],
  "File SHA-256 checksum": ["ফাইলের SHA-256 চেকসম", "بصمة الملف SHA-256"],
  "Compare checksum": ["চেকসম মিলিয়ে দেখুন", "قارن البصمة"],
  "My application documents": ["আমার আবেদনের নথি", "مستندات طلباتي"],
  "My service orders and receipts": [
    "আমার সেবার অর্ডার ও রসিদ",
    "طلبات الخدمة وإيصالاتي",
  ],
  "Check the application ID, stored filename and SHA-256 checksum.": [
    "আবেদনের আইডি, সংরক্ষিত ফাইলের নাম ও SHA-256 চেকসম দেখুন।",
    "راجع معرّف الطلب واسم الملف المحفوظ وبصمة SHA-256.",
  ],
  "Document verification is temporarily unavailable.": [
    "নথি যাচাই সাময়িকভাবে বন্ধ আছে।",
    "التحقق من المستندات غير متاح مؤقتًا.",
  ],
  "No matching document in your applications.": [
    "আপনার আবেদনগুলোতে এমন নথি পাওয়া যায়নি।",
    "لا يوجد مستند مطابق في طلباتك.",
  ],
  "Version records are temporarily unavailable.": [
    "সংস্করণের রেকর্ড এখন পাওয়া যাচ্ছে না।",
    "سجلات النسخ غير متاحة مؤقتًا.",
  ],
  "No matching recorded version in your applications.": [
    "আপনার আবেদনে এই সংস্করণ পাওয়া যায়নি।",
    "لم يتم العثور على النسخة المسجلة في طلباتك.",
  ],
  "The stored version could not be verified.": [
    "সংরক্ষিত সংস্করণটি যাচাই করা যায়নি।",
    "تعذّر التحقق من النسخة المحفوظة.",
  ],
  "The checksum differs from the recorded document.": [
    "চেকসম সংরক্ষিত নথির সঙ্গে মেলেনি।",
    "لا تطابق البصمة المستند المسجل.",
  ],
  "Enter a valid receipt or invoice reference.": [
    "রসিদ বা ইনভয়েসের সঠিক রেফারেন্স দিন।",
    "أدخل مرجع إيصال أو فاتورة صالحًا.",
  ],
  "Order records are temporarily unavailable.": [
    "অর্ডারের রেকর্ড এখন পাওয়া যাচ্ছে না।",
    "سجلات الطلبات غير متاحة مؤقتًا.",
  ],
  "Invoice records are temporarily unavailable.": [
    "ইনভয়েসের রেকর্ড এখন পাওয়া যাচ্ছে না।",
    "سجلات الفواتير غير متاحة مؤقتًا.",
  ],
  "Multiple matching records. Review the original order.": [
    "একাধিক রেকর্ড মিলেছে। মূল অর্ডারটি দেখুন।",
    "عُثر على عدة سجلات مطابقة. راجع الطلب الأصلي.",
  ],
  "No matching reference in your records.": [
    "আপনার রেকর্ডে এই রেফারেন্স পাওয়া যায়নি।",
    "لا يوجد مرجع مطابق في سجلاتك.",
  ],
  "SHA-256 matches stored document version": [
    "সংরক্ষিত নথির এই সংস্করণের সঙ্গে SHA-256 মিলেছে",
    "تطابق بصمة SHA-256 نسخة المستند المحفوظة رقم",
  ],
  "Delivery receipt recorded for": [
    "যাঁর সরবরাহের রসিদ নথিভুক্ত হয়েছে",
    "سُجّل إيصال التسليم لدى",
  ],
  "Invoice recorded": ["ইনভয়েস নথিভুক্ত হয়েছে", "الفاتورة مسجلة"],
  "Public organization profile": [
    "প্রতিষ্ঠানের প্রকাশিত পরিচিতি",
    "الملف العام للمؤسسة",
  ],
  "For registration documents or service terms, contact support and quote the organization name.":
    [
      "নিবন্ধনের নথি বা সেবার শর্ত জানতে প্রতিষ্ঠানের নাম উল্লেখ করে সহায়তা কেন্দ্রে যোগাযোগ করুন।",
      "للاستفسار عن وثائق التسجيل أو شروط الخدمة، تواصل مع الدعم واذكر اسم المؤسسة.",
    ],
  "Published openings": ["প্রকাশিত নিয়োগ", "الوظائف المنشورة"],
  "No published openings.": ["প্রকাশিত নিয়োগ নেই।", "لا توجد وظائف منشورة."],
  "An unambiguous organization reference is required to display listings.": [
    "নিয়োগ দেখাতে প্রতিষ্ঠানটিকে নির্দিষ্টভাবে শনাক্ত করা প্রয়োজন।",
    "يلزم مرجع يحدد المؤسسة بدقة لعرض وظائفها.",
  ],
  "Contact support": ["সহায়তা কেন্দ্রে যোগাযোগ", "تواصل مع الدعم"],
  "Published overseas openings for this destination": [
    "এই গন্তব্যে প্রকাশিত বিদেশি চাকরি",
    "الوظائف الخارجية المنشورة لهذه الوجهة",
  ],
  "Published overseas openings for this profession": [
    "এই পেশায় প্রকাশিত বিদেশি চাকরি",
    "الوظائف الخارجية المنشورة لهذه المهنة",
  ],
  "Official country statistics and authority reports are awaiting verified sources.":
    [
      "যাচাইকৃত উৎস পাওয়ার পর সরকারি পরিসংখ্যান ও প্রতিবেদন প্রকাশ করা হবে।",
      "ستُنشر إحصاءات الدولة وتقارير الجهات الرسمية بعد توفر مصادر موثقة.",
    ],
  "No matching published openings.": [
    "শর্ত অনুযায়ী কোনো প্রকাশিত নিয়োগ পাওয়া যায়নি।",
    "لا توجد وظائف منشورة تطابق البحث.",
  ],
  "Search openings": ["নিয়োগ খুঁজুন", "ابحث عن وظائف"],
  "Work permit services": ["ওয়ার্ক পারমিট সেবা", "خدمات تصاريح العمل"],
  "Find an agency": ["এজেন্সি খুঁজুন", "ابحث عن وكالة"],
};
export function translate(label: string, lang: Locale) {
  return lang === "en"
    ? label
    : (translations[label]?.[lang === "bn" ? 0 : 1] ?? label);
}
export function useLabel() {
  const lang = useContext(Language);
  return (label: string) => translate(label, lang);
}
