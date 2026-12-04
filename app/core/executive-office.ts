export function executiveOfficeTitle(office: unknown) {
  if (office === "platform_founder") return "Founder & Managing Director";
  if (office === "platform_executive") return "Co-Founder & Deputy Managing Director";
  return null;
}
