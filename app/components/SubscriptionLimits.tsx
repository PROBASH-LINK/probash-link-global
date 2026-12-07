import { useLabel } from "./Language";
export type SubscriptionLimits = { seats?: number | null; branches?: number | null; storageBytes?: string | null };

export function SubscriptionLimitTerms({ seats, branches, storageBytes }: SubscriptionLimits) {
  const label = useLabel();
  if (seats == null && branches == null && storageBytes == null) return null;
  return <dl aria-label={label("Contract limits for the organization")}>
    {seats != null && <><dt>{label("Maximum active memberships")}</dt><dd>{seats}</dd></>}
    {branches != null && <><dt>{label("Maximum active branches")}</dt><dd>{branches}</dd></>}
    {storageBytes != null && <><dt>{label("Maximum application storage")}</dt><dd>{BigInt(storageBytes).toLocaleString("en-US")} {label("bytes. Existing applications and ongoing cases retain evidence access.")}</dd></>}
  </dl>;
}
