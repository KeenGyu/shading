import { levSim, cutoffWindow } from "./text.js";

const MON = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };

// The SOP pays one rebate per fully paid installment. Installments due in the cut-off month
// get the regular rebate; installments due in the following months (paid ahead) get the
// ADVANCE REBATE, which is kept apart from the advance (the money paid ahead).
// "Full of 7th Oct.26 to Full of 8th Nov.26", rebate 800  ->  rebate 400 + advance rebate 400
export function splitRebate(remarks, rebate, windowStart) {
  const [wy, wm] = windowStart.split("-").map(Number);
  const advanceFrom = wy * 12 + wm;           // months after the cut-off start month count as advance
  const fulls = [];
  for (const m of String(remarks || "").matchAll(/(Full|Part) of\s+\d+(?:st|nd|rd|th)?\s+([A-Za-z]{3})\.(\d\d)/gi)) {
    if (m[1].toLowerCase() !== "full") continue;
    fulls.push((2000 + Number(m[3])) * 12 + (MON[m[2].toLowerCase()] || 0));
  }
  const eligible = fulls.filter((k) => k >= wy * 12 + wm);       // overdue installments carry no rebate
  if (!rebate || !eligible.length) return { rebate: rebate || 0, advanceRebate: 0, advanceInstallments: 0 };
  const per = rebate / eligible.length;
  const adv = eligible.filter((k) => k > advanceFrom).length;
  return { rebate: per * (eligible.length - adv), advanceRebate: per * adv, advanceInstallments: adv };
}

export function scoreMatch(a, p) {
  if (a.nn === p.nn && a.unitDate === p.unitDate) return [1, "exact"];
  const sameDate = a.unitDate && a.unitDate === p.unitDate;
  const sameModel = a.model.slice(0, 6) === p.model.slice(0, 6);
  if (sameDate) { const r = levSim(a.nn, p.nn); if (r >= 0.85) return [r, "name typo"]; }
  if (a.nn === p.nn && sameModel) return [0.9, "unit date differs"];
  if (sameModel) { const r = levSim(a.nn, p.nn); if (r >= 0.92) return [r * 0.9, "name typo"]; }
  return [0, ""];
}

export function statusOf(a, pays) {
  if (!pays.length) return "unpaid";
  if (a.category === "OVERDUE") {
    const applied = pays.reduce((s, p) => s + p.overdue, 0);
    return applied >= a.expected - 0.5 ? "paid" : "partial";
  }
  return pays.some((p) => /full\s+(of|dp)\b/i.test(p.remarks)) ? "paid" : "partial";
}

export function compare({ agingDate, entries, sop }) {
  const window = cutoffWindow(agingDate);
  const accounts = entries.map((e) => ({ ...e, expected: e.category === "OVERDUE" ? e.overdueAmount : e.monthlyDue, payments: [] }));

  // credit memos (CM / subsidy) are not payments; payments must fall inside the SOP window
  const real = sop.filter((p) => !p.doc.startsWith("CM"));
  const inWindow = real.filter((p) => p.date >= window.start && p.date <= window.end);
  const outside = real.length - inWindow.length;

  const notInAging = [];
  for (const p of inWindow) {
    let best = null;
    for (const a of accounts) {
      const [s, how] = scoreMatch(a, p);
      if (s > 0 && (!best || s > best.s)) best = { a, s, how };
    }
    if (best) best.a.payments.push({ ...p, paid: p.amount || p.dp, matchedBy: best.how, ...splitRebate(p.remarks, p.rebate, window.start) });
    else notInAging.push({ ...p, paid: p.amount || p.dp });
  }

  const section = (cat) => accounts.filter((a) => a.category === cat).map((a) => {
    const last = a.payments.map((p) => p.date).sort().pop() || null;
    return {
      no: a.no, name: a.name, unit: a.unit, unitDate: a.unitDate, address: a.address,
      expected: a.expected, outstanding: a.outstanding, status: statusOf(a, a.payments),
      paid: a.payments.reduce((s, p) => s + p.paid, 0), lastPayment: last,
      advance: a.payments.reduce((s, p) => s + p.advance, 0),
      rebate: a.payments.reduce((s, p) => s + p.rebate, 0),
      advanceRebate: a.payments.reduce((s, p) => s + p.advanceRebate, 0),
      netAdvance: a.payments.reduce((s, p) => s + p.advance - p.advanceRebate, 0),
      payments: a.payments.map((p) => ({
        doc: p.doc, date: p.date, paid: p.paid, overdue: p.overdue, current: p.current,
        advance: p.advance, rebate: p.rebate, advanceRebate: p.advanceRebate, netAdvance: p.advance - p.advanceRebate, remarks: p.remarks, matchedBy: p.matchedBy,
      })),
    };
  });

  return {
    agingDate, window, ignoredOutsideWindow: outside,
    sections: { new: section("NEW"), current: section("CURRENT"), overdue: section("OVERDUE") },
    notInAging: notInAging.map((p) => ({ doc: p.doc, date: p.date, name: p.name, unit: p.unit, unitDate: p.unitDate, paid: p.paid, remarks: p.remarks })),
  };
}