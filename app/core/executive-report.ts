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
export const operatingMetrics = {
  campaign_leads: ["Campaign leads", "Attributed leads created in this organization during the UTC period"],
  conversion: ["Campaign lead conversion", "Unique period leads with a matched order by the end of the period ÷ attributed leads"],
  attendance: ["Recorded attendance", "Closed, corrected attendance intervals overlapping the UTC period"],
  assessments: ["Reviewed staff measures", "Accepted performance results by review time"],
  performance: ["Staff targets met", "Accepted results meeting the assigned threshold ÷ accepted measures by review time"],
  certificates: ["Training certificates issued", "Independently verified certificates by issue time"],
  case_opened: ["Recruitment cases opened", "Distinct case-opening audit receipts by event time"],
  stage_late: ["Processing deadlines missed", "Stages due in the period with no on-time verification, as recorded at snapshot"],
  demand_positions: ["Approved overseas positions", "Published employer demand at the time of the approval event"],
  spend: ["Recorded advertising spend", "Sponsor receipts by recorded event time and original currency"],
} as const;
export type OperatingMetric = {id:keyof typeof operatingMetrics;value:string|null;unit:string};
export type Report = {
  id: string;
  first_day: string;
  last_day: string;
  generated_at: string;
  metrics: null | {
    operating?: OperatingMetric[];
    leads: number;
    successful: number;
    resolved: number;
    disputes: number;
    ledger: { currency: string; book: string; entries: number; net: string }[];
  };
};
