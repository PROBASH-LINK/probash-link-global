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
  { id: "support", name: "Service & support", image: "work-support", terms: /\b(support|customer service|helpdesk)\b/i },
];
export function publishedMatches(rows: Listing[], params: URLSearchParams) {
  const country = params.get("country");
  const profession = params.get("profession");
  const agency = params.get("agency");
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
