import type { Listing } from "./services";

export const destinations = [
  {
    id: "saudi-arabia",
    name: "Saudi Arabia",
    image: "home-saudi-arabia",
    locations: ["saudi arabia", "ksa"],
  },
  {
    id: "uae",
    name: "United Arab Emirates",
    image: "home-uae",
    locations: ["uae", "united arab emirates"],
  },
  { id: "qatar", name: "Qatar", image: "home-qatar", locations: ["qatar"] },
  {
    id: "malaysia",
    name: "Malaysia",
    image: "home-malaysia",
    locations: ["malaysia"],
  },
  { id: "kuwait", name: "Kuwait", image: "home-kuwait", locations: ["kuwait"] },
  { id: "singapore", name: "Singapore", image: "home-singapore", locations: ["singapore"] },
  { id: "brunei", name: "Brunei", image: "home-brunei", locations: ["brunei", "brunei darussalam"] },
  { id: "maldives", name: "Maldives", image: "home-maldives", locations: ["maldives"] },
  { id: "cyprus", name: "Cyprus", image: "home-cyprus", locations: ["cyprus"] },
  { id: "italy", name: "Italy", image: "home-italy", locations: ["italy"] },
  { id: "portugal", name: "Portugal", image: "home-portugal", locations: ["portugal"] },
];
export const professions = [
  {
    id: "driving",
    name: "Driving",
    image: "home-driving",
    terms: /\b(driver|driving|chauffeur)\b/i,
  },
  {
    id: "construction",
    name: "Construction",
    image: "home-construction",
    terms: /\b(construction|mason|scaffolder|carpenter)\b/i,
  },
  {
    id: "hospitality",
    name: "Hospitality",
    image: "home-hospitality",
    terms: /\b(hospitality|hotel|concierge|housekeeper|waiter|chef)\b/i,
  },
  { id: "electrical", name: "Electrical", image: "work-technician", terms: /\b(electrical|electrician|electricians)\b/i },
  { id: "logistics", name: "Logistics", image: "work-logistics", terms: /\b(logistics|warehouse|freight|dispatcher)\b/i },
  { id: "maintenance", name: "Maintenance", image: "v1-work-construction", terms: /\b(maintenance|equipment repair|plant fitter)\b|রক্ষণাবেক্ষণ|صيانة/iu },
  { id: "support", name: "Service & support", image: "work-support", terms: /\b(support|customer service|helpdesk)\b/i },
];
export function publishedMatches(rows: Listing[], params: URLSearchParams) {
  const country = params.get("country");
  const profession = params.get("profession");
  const agency = params.get("agency");
  const workId = params.get("work");
  const work = workTopics.find((topic) => topic.id === workId);
  const query = (params.get("q") ?? "").trim().toLocaleLowerCase();
  const destination = destinations.find((d) => d.id === country);
  const field = professions.find((p) => p.id === profession);
  return rows.filter((row) => {
    const location = row.location
      .toLowerCase()
      .split(/[,;/()·]+/)
      .map((part) => part.trim());
    return (
      (!country ||
        destination?.locations.some((name) => location.includes(name))) &&
      (!profession || field?.terms.test(row.title)) &&
      (!agency || row.organization === agency) &&
      (!workId || work?.terms.test(row.title)) &&
      [row.title, row.location, row.organization].some((value) =>
        value.toLocaleLowerCase().includes(query),
      )
    );
  });
}
export const serviceImages: Record<string, string> = {
  recruitment: "hero-recruitment",
  travel: "hero-agency-planning",
  ticketing: "hero-skilled-workers",
  pilgrimage: "hero-hajj-umrah",
};


export const originalCountryOrder = [
  "saudi-arabia", "singapore", "maldives", "kuwait", "qatar",
  "italy", "portugal", "brunei", "cyprus",
];

export const workTopics = [
  { id: "coffee-shop-worker", title: ["Coffee shop worker", "কফি শপের কর্মী", "عامل مقهى"], image: "v1-work-cafe", terms: /coffee shop|cafe|café|barista|কফি শপ|باريستا|مقهى/iu },
  { id: "factory-worker", title: ["Factory worker", "কারখানার কর্মী", "عامل مصنع"], image: "v1-work-industry", terms: /factory|production (?:worker|operator)|কারখানা|مصنع/iu },
  { id: "food-delivery-bike", title: ["Food delivery by bike", "বাইকে খাবার সরবরাহ", "توصيل الطعام بالدراجة"], image: "v1-work-delivery", terms: /(?:delivery.*(?:bike|motorcycle)|(?:bike|motorcycle).*delivery|বাইকে খাবার|توصيل.*دراجة)/iu },
  { id: "food-delivery-car", title: ["Food delivery by car", "গাড়িতে খাবার সরবরাহ", "توصيل الطعام بالسيارة"], image: "v1-work-delivery", terms: /(?:delivery.*\bcar\b|\bcar\b.*delivery|গাড়িতে খাবার|توصيل.*سيارة)/iu },
  { id: "indoor-cleaner", title: ["Indoor cleaning", "ভবনের ভেতরে পরিচ্ছন্নতার কাজ", "عامل نظافة داخلية"], image: "v1-work-hospitality", terms: /indoor clean|housekeep|পরিচ্ছন্নতা|نظافة داخلية/iu },
  { id: "residential-hotel", title: ["Residential hotel", "আবাসিক হোটেল", "فندق سكني"], image: "v1-work-hospitality", terms: /hotel|হোটেল|فندق/iu },
  { id: "restaurant-worker", title: ["Restaurant worker", "রেস্তোরাঁর কর্মী", "عامل مطعم"], image: "v1-work-hospitality", terms: /restaurant|waiter|chef|রেস্তোরাঁ|مطعم/iu },
  { id: "warehouse-worker", title: ["Warehouse worker", "গুদামের কর্মী", "عامل مستودع"], image: "v1-work-industry", terms: /warehouse|গুদাম|مستودع/iu },
] as const;


export function marketFilters(source: URLSearchParams, options: { freeText?: boolean } = {}) {
  const params = new URLSearchParams();
  const country = destinations.find((value) => value.id === source.get("country"));
  const profession = professions.find((value) => value.id === source.get("profession"));
  const work = workTopics.find((value) => value.id === source.get("work"));
  if (country) params.set("country", country.id);
  if (profession) params.set("profession", profession.id);
  if (work) params.set("work", work.id);
  if (options.freeText !== false) {
    for (const field of ["agency", "q"]) {
      const value = source.get(field)?.trim();
      if (value && value.length <= 180) params.set(field, value);
    }
  }
  const order = source.get("sort");
  if (order === "name" || order === "country") params.set("sort", order);
  return params;
}

export function marketPath(path: string, filters: URLSearchParams) {
  const url = new URL(path, "http://localhost");
  for (const [key, value] of filters) url.searchParams.set(key, value);
  return url.pathname + url.search + url.hash;
}

export function publishedWorkImage(row: Listing) {
  if (row.kind !== "jobs") return undefined;
  return workTopics.find((topic) => topic.terms.test(row.title))?.image
    ?? professions.find((profession) => profession.terms.test(row.title))?.image;
}
