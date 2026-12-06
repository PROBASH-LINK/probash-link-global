export type SubscriptionLimits = { seats?: number | null; branches?: number | null; storageBytes?: string | null };

export function SubscriptionLimitTerms({ seats, branches, storageBytes }: SubscriptionLimits) {
  if (seats == null && branches == null && storageBytes == null) return null;
  return <dl aria-label="Contract limits for the organization">
    {seats != null && <><dt>Maximum active memberships</dt><dd>{seats}</dd></>}
    {branches != null && <><dt>Maximum active branches</dt><dd>{branches}</dd></>}
    {storageBytes != null && <><dt>Maximum application storage</dt><dd>{BigInt(storageBytes).toLocaleString("en-US")} bytes. Existing applications and ongoing cases retain evidence access.</dd></>}
  </dl>;
}
