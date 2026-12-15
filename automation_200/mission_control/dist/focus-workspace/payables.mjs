/** Float gap from dates the owner stored. An empty list is an empty ledger. */

function parseDay(value) {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const [y, m, d] = value.split("-").map(Number);
  return new Date(y, m - 1, d).getTime();
}

export function daysBetween(later, earlier) {
  const a = parseDay(later);
  const b = parseDay(earlier);
  if (a == null || b == null) return null;
  return Math.round((a - b) / 86400000);
}

export function floatStatus(bill, today) {
  if (!bill || bill.sample) return { status: "EXCLUDED", gapDays: null };
  if (bill.paid) return { status: "PAID", gapDays: daysBetween(bill.expectedCheck, bill.due) };
  if (bill.due && today && bill.due < today) return { status: "OVERDUE", gapDays: daysBetween(bill.expectedCheck, bill.due) };
  const gap = daysBetween(bill.expectedCheck, bill.due);
  if (gap == null) return { status: bill.due ? "NO CUSTOMER DATE" : "NO DUE DATE", gapDays: null };
  if (gap > 3) return { status: "FLOAT GAP", gapDays: gap };
  if (gap >= 0) return { status: "TIGHT", gapDays: gap };
  return { status: "OK", gapDays: gap };
}

export function summarizeBills(bills, today) {
  const rows = (bills || []).filter(b => b && b.status !== "trashed" && !b.sample);
  let unpaid = 0;
  let floatGap = 0;
  let dueSoon = 0;
  const counted = rows.map(bill => {
    const amount = Number(bill.amount) || 0;
    const paidAmount = Number(bill.amountPaid) || 0;
    const open = bill.paid ? 0 : Math.max(0, amount - paidAmount);
    const state = floatStatus({ ...bill, paid: bill.paid || open === 0 }, today);
    unpaid += open;
    if (state.status === "FLOAT GAP") floatGap += open;
    if (!bill.paid && bill.due && today && bill.due >= today && daysBetween(bill.due, today) <= 7) dueSoon += 1;
    return { ...state, open: round2(open), id: bill.id, label: bill.label || "Untitled bill" };
  });
  return {
    sample: false,
    empty: rows.length === 0,
    count: rows.length,
    unpaid: round2(unpaid),
    floatGapExposure: round2(floatGap),
    dueSoon,
    rows: counted,
    note: rows.length === 0
      ? "Payables ledger is empty. No vendor rows are stored, so the unpaid total is 0."
      : "Totals use only bills stored on this device.",
  };
}

function round2(n) {
  return Math.round(n * 100) / 100;
}
