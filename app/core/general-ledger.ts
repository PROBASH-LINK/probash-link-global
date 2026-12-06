export type PostedJournal = {
  entry: string; reference: string; book: string; currency: string; amount: string;
  debit: string; credit: string; at: string; reversal: boolean;
};

type Line = { entry: string; reference: string; date: string; debit: boolean; reversal: boolean; amount: string };
type Balance = { account: string; book: string; currency: string; opening: bigint; debits: bigint; credits: bigint; lines: Line[] };

function exact(value: bigint) {
  const unsigned = value < 0n ? -value : value;
  return (value < 0n ? "-" : "") + (unsigned / 100n) + "." + (unsigned % 100n).toString().padStart(2, "0");
}

export function generalLedger(journals: readonly PostedJournal[], from: string, through: string) {
  if (from && through && from > through) throw new RangeError("The start date must precede the end date.");
  const balances = new Map<string, Balance>();
  for (const journal of journals) {
    const timestamp = new Date(journal.at);
    if (!Number.isFinite(timestamp.getTime()) || !/^\d+\.\d{2}$/.test(journal.amount)) throw new RangeError("A posted journal needs review.");
    const date = timestamp.toISOString().slice(0, 10);
    if (through && date > through) continue;
    const amount = BigInt(journal.amount.replace(".", ""));
    for (const debit of [true, false]) {
      const account = debit ? journal.debit : journal.credit;
      const key = JSON.stringify([journal.book, journal.currency, account]);
      let row = balances.get(key);
      if (!row) {
        row = { book: journal.book, currency: journal.currency, account, opening: 0n, debits: 0n, credits: 0n, lines: [] };
        balances.set(key, row);
      }
      if (from && date < from) row.opening += debit ? amount : -amount;
      else {
        if (debit) row.debits += amount;
        else row.credits += amount;
        row.lines.push({ entry: journal.entry, reference: journal.reference, date, debit, reversal: journal.reversal, amount: journal.amount });
      }
    }
  }
  return [...balances.values()].sort((a,b) => a.book.localeCompare(b.book) || a.currency.localeCompare(b.currency) || a.account.localeCompare(b.account))
    .map(row => ({ book: row.book, currency: row.currency, account: row.account, opening: exact(row.opening), debit: exact(row.debits), credit: exact(row.credits),
      closing: exact(row.opening + row.debits - row.credits), lines: row.lines.sort((a,b) => a.date.localeCompare(b.date) || a.entry.localeCompare(b.entry)) }));
}
