type Entry = { book: string; currency: string; amount: string; posted: boolean; reconciled: boolean };
type Bucket = { count: number; minor: bigint; invalid?: boolean };

function display(bucket: Bucket) {
  if (bucket.invalid) return { count: bucket.count, amount: "Amount requires review" };
  const value = bucket.minor < 0n ? -bucket.minor : bucket.minor;
  return { count: bucket.count, amount: (bucket.minor < 0n ? "-" : "") + (value / 100n) + "." + (value % 100n).toString().padStart(2,"0") };
}

export function financeBookSummary(entries: readonly Entry[]) {
  const groups = new Map<string,{ book: string; currency: string; pending: Bucket; posted: Bucket; reconciled: Bucket }>();
  for (const entry of entries) {
    const key = entry.book + "/" + entry.currency;
    let group = groups.get(key);
    if (!group) {
      group = {book: entry.book, currency: entry.currency, pending: {count:0,minor:0n}, posted: {count:0,minor:0n}, reconciled: {count:0,minor:0n}};
      groups.set(key,group);
    }
    // finance_entries.amount is an exact NUMERIC(16,2) returned by PostgreSQL as text.
    const bucket = entry.reconciled ? group.reconciled : entry.posted ? group.posted : group.pending;
    if (/^-?\d+\.\d{2}$/.test(entry.amount)) bucket.minor += BigInt(entry.amount.replace(".",""));
    else bucket.invalid = true;
    bucket.count++;
  }
  return Array.from(groups.values()).sort((a,b)=>a.book.localeCompare(b.book)||a.currency.localeCompare(b.currency)).map(group=>({
    book:group.book, currency:group.currency, pending:display(group.pending), posted:display(group.posted), reconciled:display(group.reconciled),
  }));
}
