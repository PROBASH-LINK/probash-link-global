export type SubscriptionLimits = { seats?: number | null; branches?: number | null };

export function SubscriptionLimitTerms({ seats, branches }: SubscriptionLimits) {
  if (seats == null && branches == null) return null;
  return <dl aria-label="Contract limits for the organization">
    {seats != null && <><dt>Maximum active memberships</dt><dd>{seats}</dd></>}
    {branches != null && <><dt>Maximum active branches</dt><dd>{branches}</dd></>}
  </dl>;
}
