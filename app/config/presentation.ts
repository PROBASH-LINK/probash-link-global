export type Locale = "en" | "bn" | "ar";
export type Theme = "auto" | "light" | "dark";

export function isWorkspaceRoute(pathname: string) {
  return /^\/(?:track|workspace|organization|employee|employment|work|executive|recruitment\/activation|account)(?:\/|$)/.test(pathname);
}
export function preferences(raw: string) {
  const parts = raw.split(";").map((x) => x.trim());
  const lang = parts.find((x) => x.startsWith("plg_lang="))?.slice(9);
  const theme = parts.find((x) => x.startsWith("plg_theme="))?.slice(10);
  return {
    lang: (lang === "bn" || lang === "ar" ? lang : "en") as Locale,
    theme: (theme === "dark" || theme === "light" ? theme : "auto") as Theme,
  };
}
export const labels: Record<Locale, string[]> = {
  en: [
    "Services",
    "Overseas jobs",
    "Careers",
    "Partners",
    "Support",
    "Explore",
    "Secure login",
    "Menu",
    "Countries",
    "Professions",
    "Agency directory",
    "Work permits",
    "Track application",
    "Check documents and receipts",
    "Contact",
  ],
  bn: [
    "সেবাসমূহ",
    "বিদেশে চাকরি",
    "কর্পোরেট চাকরি",
    "অংশীদার",
    "সহায়তা",
    "অনুসন্ধান",
    "নিরাপদ লগইন",
    "মেনু",
    "দেশসমূহ",
    "পেশাসমূহ",
    "এজেন্সি তালিকা",
    "ওয়ার্ক পারমিট",
    "আবেদন অনুসরণ",
    "নথি ও রসিদ যাচাই",
    "যোগাযোগ",
  ],
  ar: [
    "الخدمات",
    "وظائف الخارج",
    "الوظائف المؤسسية",
    "الشركاء",
    "الدعم",
    "استكشف",
    "تسجيل الدخول",
    "القائمة",
    "الدول",
    "المهن",
    "دليل الوكالات",
    "تصاريح العمل",
    "تتبع الطلب",
    "التحقق من المستندات والإيصالات",
    "اتصل بنا",
  ],
};
