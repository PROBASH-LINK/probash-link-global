import { workflowStateLabel } from "../config/workflow-states";
import { operationLabels } from "../config/operation-labels";
import { commercialLabels } from "../config/commercial-labels";
import { publicLabels } from "../config/public-labels";
import { workspaceLabels } from "../config/workspace-labels";
import { createContext, useContext } from "react";
import type { Locale } from "../config/presentation";
export const Language = createContext<Locale>("en");
export function useText() {
  const lang = useContext(Language);
  return (en: string, bn: string, ar: string) =>
    lang === "ar" ? ar : lang === "bn" ? bn : en;
}

const translations: Record<string, readonly [string, string]> = {
  ...workspaceLabels,
  ...publicLabels,
  ...commercialLabels,
  ...operationLabels,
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
  "Choose priorities for today on this device.": [
    "আজকের অগ্রাধিকার এই ডিভাইসে বেছে নিন।",
    "اختر أولويات اليوم على هذا الجهاز.",
  ],
  "Review pending decisions": [
    "অপেক্ষমাণ সিদ্ধান্ত দেখুন",
    "راجع القرارات المعلقة",
  ],
  "Review organization reports": [
    "প্রতিষ্ঠানের প্রতিবেদন দেখুন",
    "راجع تقارير المؤسسة",
  ],
  "Complete a learning exercise": [
    "একটি অনুশীলন শেষ করুন",
    "أكمل تمرينًا تعليميًا",
  ],
  "Personal executive academy": [
    "নির্বাহীদের ব্যক্তিগত একাডেমি",
    "الأكاديمية التنفيذية الشخصية",
  ],
  "Completed on this device": ["এই ডিভাইসে সম্পন্ন", "اكتملت على هذا الجهاز"],
  Lesson: ["পাঠ", "الدرس"],
  "Open lesson and exercise": ["পাঠ ও অনুশীলন খুলুন", "افتح الدرس والتمرين"],
  "Correct. Lesson completed.": [
    "সঠিক উত্তর। পাঠ সম্পন্ন হয়েছে।",
    "إجابة صحيحة. اكتمل الدرس.",
  ],
  "Review the lesson and try again.": [
    "পাঠটি দেখে আবার চেষ্টা করুন।",
    "راجع الدرس وحاول مجددًا.",
  ],
  "Workspace menu": ["কর্মক্ষেত্রের মেনু", "قائمة مساحة العمل"],
  "Workspace navigation": ["কর্মক্ষেত্রের নেভিগেশন", "التنقل في مساحة العمل"],
  "Close menu": ["মেনু বন্ধ করুন", "أغلق القائمة"],
  "Expand sidebar": ["পাশের মেনু বড় করুন", "وسّع القائمة الجانبية"],
  "Collapse sidebar": ["পাশের মেনু ছোট করুন", "اطوِ القائمة الجانبية"],
  "Your profile": ["আপনার প্রোফাইল", "ملفك الشخصي"],
  "Profile & security": ["প্রোফাইল ও নিরাপত্তা", "الملف الشخصي والأمان"],
  Organization: ["প্রতিষ্ঠান", "المؤسسة"],
  "Business intelligence & exports": [
    "ব্যবসায়িক বিশ্লেষণ ও রপ্তানি",
    "تحليلات الأعمال والتصدير",
  ],
  "Financial policies": ["আর্থিক নীতিমালা", "السياسات المالية"],
  "Open assigned operations": ["নির্ধারিত কার্যক্রম খুলুন", "افتح العمليات المسندة"],
  "No organizations available.": [
    "কোনো প্রতিষ্ঠান পাওয়া যায়নি।",
    "لا توجد مؤسسات متاحة.",
  ],
  "All assigned workspaces": [
    "আমার নির্ধারিত কর্মক্ষেত্র",
    "جميع مساحات العمل المسندة",
  ],
  "Security settings": ["নিরাপত্তা সেটিংস", "إعدادات الأمان"],
  "Security activity": ["নিরাপত্তা কার্যক্রম", "نشاط الأمان"],
  "Latest report": ["সর্বশেষ প্রতিবেদন", "أحدث تقرير"],
  "The saved report is temporarily unavailable.": [
    "সংরক্ষিত প্রতিবেদনটি এখন পাওয়া যাচ্ছে না।",
    "التقرير المحفوظ غير متاح مؤقتًا.",
  ],
  "Latest saved report": ["সর্বশেষ সংরক্ষিত প্রতিবেদন", "أحدث تقرير محفوظ"],
  Unavailable: ["তথ্য পাওয়া যায়নি", "غير متاح"],
  "Processing deadlines were missed in this reporting period. Review the case history and report dates.":
    [
      "এই সময়ে প্রসেসিংয়ের সময়সীমা অতিক্রান্ত হয়েছে। কেসের ইতিহাস ও প্রতিবেদনের তারিখ দেখুন।",
      "فاتت مواعيد إنجاز خلال هذه الفترة. راجع سجل الحالات وتواريخ التقرير.",
    ],
  "Reconciled balances": ["মিলিয়ে দেখা স্থিতি", "الأرصدة المطابقة"],
  "No reconciled entries in this period.": [
    "এই সময়ে মিলিয়ে দেখা কোনো এন্ট্রি নেই।",
    "لا توجد قيود مطابقة في هذه الفترة.",
  ],
  "Open this report and export": [
    "প্রতিবেদন খুলুন ও রপ্তানি করুন",
    "افتح التقرير وصدّره",
  ],
  "No saved report for the selected organization.": [
    "নির্বাচিত প্রতিষ্ঠানের সংরক্ষিত প্রতিবেদন নেই।",
    "لا يوجد تقرير محفوظ للمؤسسة المحددة.",
  ],
  "Employer-requested positions grouped by the country workflow and advertised profession.":
    [
      "দেশের প্রক্রিয়া ও বিজ্ঞাপিত পেশা অনুযায়ী নিয়োগকর্তার চাহিদাপত্রের পদসংখ্যা।",
      "الوظائف المطلوبة من أصحاب العمل حسب مسار الدولة والمهنة المعلنة.",
    ],
  "Demand records are temporarily unavailable.": [
    "চাহিদাপত্রের তথ্য এখন পাওয়া যাচ্ছে না।",
    "سجلات الطلب على العمالة غير متاحة مؤقتًا.",
  ],
  "Positions by decision": ["সিদ্ধান্তভিত্তিক পদসংখ্যা", "الوظائف حسب القرار"],
  "Country workflow": ["দেশভিত্তিক প্রক্রিয়া", "مسار الدولة"],
  Profession: ["পেশা", "المهنة"],
  Approved: ["অনুমোদিত", "معتمد"],
  "Awaiting review": ["পর্যালোচনার অপেক্ষায়", "قيد المراجعة"],
  Declined: ["প্রত্যাখ্যাত", "مرفوض"],
  "No employer demands recorded.": [
    "নিয়োগকর্তার চাহিদাপত্র নথিভুক্ত নেই।",
    "لا توجد طلبات توظيف مسجلة.",
  ],
  "New CRM leads": ["নতুন সম্ভাব্য গ্রাহক", "عملاء محتملون جدد"],
  "Successful employment closures": [
    "সফল কর্মসংস্থানের নিষ্পত্তি",
    "حالات توظيف ناجحة مغلقة",
  ],
  "Cases closed with a resolution": [
    "প্রতিকারের মাধ্যমে নিষ্পত্তি",
    "حالات مغلقة بتسوية",
  ],
  "Complaints raised": ["দাখিল করা অভিযোগ", "الشكاوى المقدمة"],
  "Campaign leads": [
    "প্রচারণা থেকে আসা সম্ভাব্য গ্রাহক",
    "عملاء الحملات المحتملون",
  ],
  "Campaign lead conversion": ["প্রচারণার গ্রাহক রূপান্তর", "تحويل عملاء الحملات"],
  "Recorded attendance": ["নথিভুক্ত উপস্থিতি", "الحضور المسجل"],
  "Reviewed staff measures": ["পর্যালোচিত কর্মফল", "مقاييس الموظفين المراجعة"],
  "Staff targets met": ["পূরণকৃত কর্মী লক্ষ্য", "أهداف الموظفين المحققة"],
  "Training certificates issued": [
    "ইস্যু করা প্রশিক্ষণ সনদ",
    "شهادات التدريب الصادرة",
  ],
  "Recruitment cases opened": ["নতুন নিয়োগ কেস", "حالات التوظيف المفتوحة"],
  "Processing deadlines missed": [
    "অতিক্রান্ত প্রসেসিং সময়সীমা",
    "مواعيد المعالجة الفائتة",
  ],
  "Approved overseas positions": [
    "অনুমোদিত বিদেশি পদ",
    "الوظائف الخارجية المعتمدة",
  ],
  "Recorded advertising spend": [
    "নথিভুক্ত বিজ্ঞাপন ব্যয়",
    "الإنفاق الإعلاني المسجل",
  ],
  "Saved reports": ["সংরক্ষিত প্রতিবেদন", "التقارير المحفوظة"],
  "Organization report": ["প্রতিষ্ঠানের প্রতিবেদন", "تقرير المؤسسة"],
  "Organization reference": ["প্রতিষ্ঠানের রেফারেন্স", "مرجع المؤسسة"],
  "Snapshot taken": ["প্রতিবেদন সংরক্ষণের সময়", "وقت حفظ التقرير"],
  "Operating indicators": ["কার্যক্রমের সূচক", "مؤشرات التشغيل"],
  "Reconciled ledger": ["মিলিয়ে দেখা খতিয়ান", "دفتر القيود المطابقة"],
  "All reports": ["সব প্রতিবেদন", "جميع التقارير"],
  "Download report CSV": ["প্রতিবেদন CSV ডাউনলোড করুন", "نزّل التقرير بصيغة CSV"],
  "First day (UTC)": ["শুরুর তারিখ (UTC)", "أول يوم (UTC)"],
  "Last day (UTC)": ["শেষ তারিখ (UTC)", "آخر يوم (UTC)"],
  "Save report": ["প্রতিবেদন সংরক্ষণ করুন", "احفظ التقرير"],
  "No saved reports for this organization.": [
    "এই প্রতিষ্ঠানের সংরক্ষিত প্রতিবেদন নেই।",
    "لا توجد تقارير محفوظة لهذه المؤسسة.",
  ],
  "These indicators were not collected in this saved report.": [
    "এই সংরক্ষিত প্রতিবেদনে সূচকগুলো সংগ্রহ করা হয়নি।",
    "لم تُجمع هذه المؤشرات لهذا التقرير المحفوظ.",
  ],
  About: ["পরিচিতি", "نبذة عنا"],
  Subscriptions: ["সাবস্ক্রিপশন", "الاشتراكات"],
  Complaints: ["অভিযোগ", "الشكاوى"],
  System: ["ডিভাইসের সেটিংস", "إعدادات الجهاز"],
  Light: ["হালকা", "فاتح"],
  Dark: ["গাঢ়", "داكن"],
  "Previous scene": ["আগের দৃশ্য", "المشهد السابق"],
  "Next scene": ["পরের দৃশ্য", "المشهد التالي"],
  Pause: ["বিরতি", "إيقاف مؤقت"],
  Play: ["চালু করুন", "تشغيل"],
  "Recruitment and travel": ["নিয়োগ ও ভ্রমণ", "التوظيف والسفر"],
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

export function useWorkflowLabel() {
  const locale = useContext(Language);
  return (value: string) => workflowStateLabel(value, locale);
}

export function WorkflowState({ value }: { value?: string | null }) {
  const stateLabel = useWorkflowLabel();
  return value == null ? null : stateLabel(value);
}

export function LocalText({ value }: { value: string }) {
  const label = useLabel();
  return label(value);
}
