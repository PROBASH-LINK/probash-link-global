type Module = {
  code: string;
  name: string;
  section?: string;
  paths?: readonly string[];
};
export const executiveModuleGroups: readonly { name: string; modules: readonly Module[] }[] = [
  { name: "Governance & administration", modules: [
    { code: "M01", name: "Identity, Authentication & Security", section: "settings" },
    { code: "M02", name: "Executive Governance & Dual Approval", section: "governance" },
    { code: "M03", name: "Organization, Branch & Department", section: "portfolio", paths: ["structure"] },
    { code: "M04", name: "User, Role, Permission & Delegation", section: "users", paths: ["delegation", "employees"] },
    { code: "M05", name: "Subscription, Licensing & Entitlements", paths: ["subscriptions"] },
    { code: "M28", name: "Audit, Compliance, Backup & Recovery", paths: ["audit"] },
  ] },
  { name: "Commercial operations", modules: [
    { code: "M06", name: "Business Partners & Digital Agreements", paths: ["agreements"] },
    { code: "M07", name: "Service Marketplace & Orders", paths: ["orders"] },
    { code: "M08", name: "Marketing, Advertising & Lead Distribution", paths: ["campaigns"] },
    { code: "M09", name: "CRM, WhatsApp & Communication", section: "crm", paths: ["crm", "conversations"] },
    { code: "M23", name: "Travel, Tours & Air Ticketing", paths: ["travel-packages", "orders"] },
    { code: "M24", name: "Hajj & Umrah Management", paths: ["orders"] },
    { code: "M25", name: "Branding, Website & Digital Services", paths: ["brand-domains"] },
  ] },
  { name: "Recruitment & processing", modules: [
    { code: "M10", name: "Employer, Job Demand & Recruitment", paths: ["employer-demands", "requisitions"] },
    { code: "M11", name: "Candidate, Client Portal & Tracking", section: "clients" },
    { code: "M12", name: "Passport, Documents & Custody", section: "passports", paths: ["processing"] },
    { code: "M13", name: "Medical, Takamol & Skill Training", paths: ["assessments", "training"] },
    { code: "M14", name: "Processing Office & Inter-Agency Operations", section: "passports", paths: ["processing"] },
    { code: "M15", name: "Visa, MOFA, Tasheer & Clearance", section: "pipeline", paths: ["cases"] },
    { code: "M16", name: "BMET, Ticket & Departure", paths: ["departures"] },
    { code: "M17", name: "Overseas Representatives & Airport Receiving", paths: ["departures"] },
    { code: "M18", name: "Company Handover, Iqama & Employment", section: "pipeline", paths: ["cases"] },
    { code: "M19", name: "Post-Arrival Support & Case Closure", section: "pipeline", paths: ["cases"] },
    { code: "M22", name: "Complaints, Compensation & Disputes", paths: ["appeals"] },
  ] },
  { name: "People & finance", modules: [
    { code: "M20", name: "Finance, Payments, Commission & Settlement", section: "finance", paths: ["finance"] },
    { code: "M21", name: "Human Capital Management, Talent Acquisition & HRMS",
      paths: ["hiring", "employee-work", "shift-requests", "timesheets", "employment-terms", "payroll",
        "personnel-changes", "staff-reviews", "offboarding", "attendance", "training", "requisitions"] },
  ] },
  { name: "Intelligence & automation", modules: [
    { code: "M26", name: "Executive Reporting & Business Intelligence", section: "operating-overview" },
    { code: "M27", name: "AI Assistant, Automation & Integrations", paths: ["assistant"] },
  ] },
];

export const executiveModules = executiveModuleGroups.flatMap(group => group.modules).sort((a, b) => a.code.localeCompare(b.code));

export function executiveModuleName(code: string) {
  return executiveModules.find(module => module.code === code)?.name ?? "Module unavailable";
}
