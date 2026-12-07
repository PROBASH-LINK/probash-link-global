export const services = [
  {
    slug: "recruitment",
    name: "Overseas recruitment",
    section: "Work abroad",
    description:
      "Explore overseas openings, application requirements and the steps before departure.",
    to: "/jobs",
  },
  {
    slug: "travel",
    name: "Travel & tours",
    section: "Travel services",
    description:
      "Request an itinerary, travel dates and a quotation for your group.",
    to: "/request/travel",
  },
  {
    slug: "ticketing",
    name: "Air tickets",
    section: "Travel services",
    description:
      "Request a flight quotation or assistance with an existing booking.",
    to: "/request/ticketing",
  },
  {
    slug: "pilgrimage",
    name: "Hajj & Umrah",
    section: "Pilgrimage",
    description:
      "Enquire about pilgrimage packages, group arrangements and operator availability.",
    to: "/request/pilgrimage",
  },
  {
    slug: "digital",
    name: "Digital services",
    section: "Business services",
    description:
      "Request branding, website development and business software services.",
    to: "/request/digital",
  },
  {
    slug: "partnership",
    name: "Business partnerships",
    section: "Business services",
    description:
      "Discuss an agency partnership, processing agreement or service package.",
    to: "/contact?topic=partnership",
  },
] as const;
export type Listing = {
  id: string;
  kind: "jobs" | "careers";
  title: string;
  location: string;
  summary: string;
  organization: string;
};
export type Catalog = {
  organizations: { id: string; name: string }[];
  listings: Listing[];
};
export const pages: Record<
  string,
  { title: string; intro: string; links: [string, string][] }
> = {
  "work-permits": {title:"Work permits",intro:"Review the published opening and its responsible agency. Your assigned case workspace holds individual clearance records.",links:[["Explore overseas jobs","/jobs"],["My employment cases","/track/cases"]]},
  "how-it-works": {
    title: "How it works", intro: "Compare destinations and work information. Get to know the agencies before taking your next step.",
    links: [["Explore overseas jobs", "/jobs"], ["Agency directory", "/directory"], ["Track an application", "/track"]],
  },
  privacy: {
    title: "Privacy", intro: "Find a published opening, check its agency and terms, then apply and track your application.",
    links: [["Track an application", "/track"], ["Contact support", "/contact"]],
  },
  terms: {
    title: "Service terms", intro: "Share identity documents only in your private application workspace. Use support for questions about an existing record.",
    links: [["Agency directory", "/directory"], ["Contact support", "/contact"]],
  },
  about: {
    title: "About PROBASH LINK",
    intro:
      "A shared point of access for overseas recruitment, travel and partner services. Each participating organization retains responsibility for its own agreements and cases.",
    links: [
      ["Explore our services", "/services"],
      ["Agency directory", "/directory"],
    ],
  },
  countries: {
    title: "Country guidance",
    intro:
      "Recruitment steps depend on the destination, employer and approved job demand. Confirm applicable requirements with the responsible agency before making a payment.",
    links: [
      ["Browse overseas jobs", "/jobs"],
      ["Ask for support", "/contact"],
    ],
  },
  subscriptions: {
    title: "Organization subscriptions",
    intro:
      "Discuss modules, staff access and branch requirements with the partnerships team. Pricing and entitlements require an approved agreement.",
    links: [["Enquire about a package", "/contact?topic=subscription"]],
  },
  support: {
    title: "Support centre",
    intro:
      "Track a submitted request, contact the support team or submit a confidential complaint through your verified account.",
    links: [
      ["Track an application", "/track"],
      ["Contact support", "/contact"],
      ["Submit a complaint", "/complaints"],
    ],
  },
  apply: {
    title: "Choose your application",
    intro:
      "Overseas placements and corporate employment have separate application and review processes.",
    links: [
      ["Overseas opportunities", "/jobs"],
      ["Corporate careers", "/careers"],
    ],
  },
};
