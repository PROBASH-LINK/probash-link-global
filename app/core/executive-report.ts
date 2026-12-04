export const counts = [
  ["leads", "New CRM leads", "CRM lead creation"],
  [
    "successful",
    "Successful employment closures",
    "Successful cases by closure time",
  ],
  [
    "resolved",
    "Cases closed with a resolution",
    "Exceptional cases by closure time",
  ],
  ["disputes", "Complaints raised", "Case dispute creation"],
] as const;
export type Report = {
  id: string;
  first_day: string;
  last_day: string;
  generated_at: string;
  metrics: null | {
    leads: number;
    successful: number;
    resolved: number;
    disputes: number;
    ledger: { currency: string; book: string; entries: number; net: string }[];
  };
};
