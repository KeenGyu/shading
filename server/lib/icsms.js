// ICSMS flow. Unlike BMS (PDF aging), ICSMS aging comes as .xlsx, one file per area and category
// (CURRENT / OVERDUE / NEW ACCOUNTS), and the SOP is one .xlsx for the whole branch with an Area column.
import XLSX from "xlsx";
import { ndate, nname, nmodel, isoUTC, cutoffWindow } from "./text.js";
import { scoreMatch, statusOf } from "./compare.js";

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const num = (v) => (typeof v === "number" ? v : parseFloat(String(v ?? "").replace(/[^0-9.\-]/g, "")) || 0);
const str = (v) => (v == null ? "" : String(v).replace(/\u00a0/g, " ").replace(/\s+/g, " ").trim());
const lc = (v) => str(v).toLowerCase();

function readRows(buffer) {
  const wb = XLSX.read(buffer, { type: "buffer", cellDates: true });
  return XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: true, defval: null });
}

function toISO(v) {
  if (v instanceof Date) return isoUTC(new Date(v.getTime() + 12 * 3600e3));
  const s = String(v ?? "");
  let m = s.match(/(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = s.match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  return m ? `${m[3]}-${m[1].padStart(2, "0")}-${m[2].padStart(2, "0")}` : "";
}

// "Nov 04, 2026" -> 2026-11-04
function wordDate(s) {
  const m = String(s || "").match(/([A-Za-z]{3})[a-z]*\.?\s+(\d{1,2}),?\s*(\d{4})/);
  const mi = m ? MONTHS.indexOf(m[1].toLowerCase()) : -1;
  return m && mi >= 0 ? `${m[3]}-${String(mi + 1).padStart(2, "0")}-${m[2].padStart(2, "0")}` : "";
}

// "ABAN, ERNILO F. (FW110D-E1BLACK)- 11/22/2025 BRGY. KABULAKAN ..."  (aging, address may trail)
// "ABRENICA, CLINT (FW110D-D1RED) 12/27/2024"                          (SOP)
export function splitIcsmsCustomer(text, addressCell = "") {
  const t = str(text);
  const i = t.indexOf("(");
  const j = i >= 0 ? t.indexOf(")", i) : -1;
  const dm = t.match(/(\d{1,2}\/\d{1,2}\/\d{2,4})/);
  const name = (i >= 0 ? t.slice(0, i) : dm ? t.slice(0, dm.index) : t).replace(/[-\s]+$/, "").trim();
  const unit = i >= 0 ? t.slice(i + 1, j >= 0 ? j : undefined).trim() : "";
  const after = j >= 0 ? t.slice(j + 1) : "";
  const dAfter = after.match(/(\d{1,2}\/\d{1,2}\/\d{2,4})/);
  const unitDate = ndate(dAfter ? dAfter[1] : dm ? dm[1] : "");
  const trailing = dAfter ? after.slice(dAfter.index + dAfter[1].length) : after;
  const address = str(addressCell) || trailing.replace(/^[\s\-–]+/, "").trim();
  return { name, unit, unitDate, address, nn: nname(name), model: nmodel(unit) };
}

function headerMap(row) {
  const col = {};
  row.forEach((c, i) => { const k = lc(c); if (k && !(k in col)) col[k] = i; });
  return col;
}

// ---------------------------------------------------------------- aging
export function parseIcsmsAging(buffer, filename = "") {
  const rows = readRows(buffer);
  let title = "";
  for (const r of rows.slice(0, 6)) for (const c of r) if (/(aging report|new accounts report)/i.test(str(c))) title = str(c);
  if (!title) throw new Error(`${filename}: this does not look like an ICSMS aging report (no title row).`);

  const category = /new accounts/i.test(title) ? "NEW" : /overdue/i.test(title) ? "OVERDUE" : /current/i.test(title) ? "CURRENT" : null;
  if (!category) throw new Error(`${filename}: could not tell if this is the Current, Overdue or New Accounts aging.`);
  const titleArea = (title.match(/AREA\s*(\d+)/i) || [])[1];
  const to = title.match(/To:\s*([A-Za-z]+\s+\d{1,2},?\s*\d{4})/i) || title.match(/As of\s+([A-Za-z]+\s+\d{1,2},?\s*\d{4})/i);
  const agingDate = wordDate(to?.[1]);

  const h = rows.findIndex((r) => r.some((c) => str(c) === "#") && r.some((c) => lc(c) === "customer"));
  if (h < 0) throw new Error(`${filename}: could not find the header row (# / Customer).`);
  const col = headerMap(rows[h]);
  const need = category === "OVERDUE" ? ["customer", "ma", "tod"] : ["customer", "ma"];
  for (const k of need) if (!(k in col)) throw new Error(`${filename}: missing column "${k.toUpperCase()}".`);
  const noCol = rows[h].findIndex((c) => str(c) === "#");

  const entries = [];
  for (const r of rows.slice(h + 1)) {
    const no = r[noCol];
    if (typeof no !== "number" || !Number.isInteger(no)) continue;   // TOTAL / Generated on rows
    const addressCell = "address" in col ? r[col.address] : "";
    const cust = splitIcsmsCustomer(r[col.customer], addressCell);
    const rowArea = "area" in col ? (str(r[col.area]).match(/(\d+)/) || [])[1] : null;
    const area = rowArea || titleArea;
    if (!area) throw new Error(`${filename}: could not read the area.`);
    entries.push({
      category, no, area: `AREA ${area}`, ...cust,
      monthlyDue: num(r[col.ma]),
      overdueAmount: category === "OVERDUE" ? num(r[col.tod]) : num(r[col.overdue]),
      outstanding: num(r[col["o/b"]]),
    });
  }
  const areas = [...new Set(entries.map((e) => e.area))];
  return { category, area: titleArea ? `AREA ${titleArea}` : areas.join(", "), areas, agingDate, entries, filename };
}

// ---------------------------------------------------------------- SOP
export function parseIcsmsSop(buffer) {
  const rows = readRows(buffer);
  let title = "";
  for (const r of rows.slice(0, 6)) for (const c of r) if (/summary of payments/i.test(str(c))) title = str(c);
  const dates = [...title.matchAll(/(?:From|To):\s*([A-Za-z]+\s+\d{1,2},?\s*\d{4})/gi)].map((m) => wordDate(m[1]));
  const window = dates.length === 2 ? { start: dates[0], end: dates[1] } : null;

  const h = rows.findIndex((r) => r.some((c) => lc(c) === "doc") && r.some((c) => lc(c) === "customer"));
  if (h < 0) throw new Error("SOP file: could not find the header row (Doc / Customer). Is this an ICSMS SOP?");
  const head = rows[h];
  const col = headerMap(head);
  for (const k of ["doc", "date", "customer", "area", "dp", "total payment", "overdue", "current", "advance"]) {
    if (!(k in col)) throw new Error(`SOP file: missing column "${k}".`);
  }
  // each of Overdue / Current / Advance is followed by its own "Rebate" column
  const rebateAfter = (c) => head.findIndex((v, i) => i > c && lc(v) === "rebate");
  const cOD = col.overdue, cCur = col.current, cAdv = col.advance;
  const rbOD = rebateAfter(cOD), rbCur = rebateAfter(cCur), rbAdv = rebateAfter(cAdv);

  const out = [];
  for (const r of rows.slice(h + 1)) {
    if (typeof r[0] !== "number") continue;
    const doc = str(r[col.doc]);
    if (!doc) continue;
    const cust = splitIcsmsCustomer(r[col.customer]);
    const area = (str(r[col.area]).match(/(\d+)/) || [])[1];
    out.push({
      doc, date: toISO(r[col.date]), raw: str(r[col.customer]), ...cust,
      area: area ? `AREA ${area}` : "",
      dp: num(r[col.dp]), amount: num(r[col["total payment"]]),
      overdue: num(r[cOD]), current: num(r[cCur]), advance: num(r[cAdv]),
      rebate: num(r[rbOD]) + num(r[rbCur]),          // rebate earned on the overdue + current installments
      advanceRebate: num(r[rbAdv]),                   // rebate on installments paid ahead
      remarks: str(r[col.remarks]),
    });
  }
  if (!out.length) throw new Error("SOP file: no payment rows found.");
  return { rows: out, window };
}

// ---------------------------------------------------------------- compare
const mode = (arr) => {
  const n = {}; arr.forEach((x) => { if (x) n[x] = (n[x] || 0) + 1; });
  return Object.entries(n).sort((a, b) => b[1] - a[1])[0]?.[0] || "";
};
const areaNo = (a) => parseInt(String(a).replace(/\D/g, ""), 10) || 0;

export function compareIcsms({ agings, sop }) {
  const entries = agings.flatMap((a) => a.entries);
  const agingDate = mode(agings.filter((a) => a.category !== "NEW").map((a) => a.agingDate)) || mode(agings.map((a) => a.agingDate));
  const window = sop.window || cutoffWindow(agingDate);
  const accounts = entries.map((e) => ({ ...e, expected: e.category === "OVERDUE" ? e.overdueAmount : e.monthlyDue, payments: [] }));

  const real = sop.rows.filter((p) => !/^CM\b/i.test(p.doc));     // credit memos / subsidy are not payments
  const inWindow = real.filter((p) => p.date >= window.start && p.date <= window.end);
  const outside = real.length - inWindow.length;

  const notInAging = [];
  for (const p of inWindow) {
    let best = null;
    for (const a of accounts) {
      let [s, how] = scoreMatch(a, p);
      if (s <= 0) continue;
      if (a.area === p.area) s += 0.001;                           // same area wins a tie
      if (!best || s > best.s) best = { a, s, how };
    }
    const paid = p.amount || p.dp;
    if (best) best.a.payments.push({ ...p, paid, matchedBy: best.how });
    else notInAging.push({ ...p, paid });
  }

  const section = (cat) => accounts.filter((a) => a.category === cat).map((a) => {
    const last = a.payments.map((p) => p.date).sort().pop() || null;
    const sum = (k) => a.payments.reduce((s, p) => s + p[k], 0);
    return {
      no: a.no, area: a.area, name: a.name, unit: a.unit, unitDate: a.unitDate, address: a.address,
      expected: a.expected, outstanding: a.outstanding, status: statusOf(a, a.payments),
      paid: sum("paid"), lastPayment: last, advance: sum("advance"), rebate: sum("rebate"), advanceRebate: sum("advanceRebate"),
      netAdvance: sum("advance") - sum("advanceRebate"),
      payments: a.payments.map((p) => ({
        doc: p.doc, date: p.date, paid: p.paid, overdue: p.overdue, current: p.current, advance: p.advance,
        rebate: p.rebate, advanceRebate: p.advanceRebate, netAdvance: p.advance - p.advanceRebate, remarks: p.remarks, matchedBy: p.matchedBy,
      })),
    };
  });

  const areas = [...new Set([...accounts.map((a) => a.area), ...notInAging.map((p) => p.area).filter(Boolean)])].sort((a, b) => areaNo(a) - areaNo(b));
  return {
    system: "icsms", agingDate, window, ignoredOutsideWindow: outside, areas,
    files: agings.map((a) => ({ name: a.filename, area: a.area, category: a.category, rows: a.entries.length })),
    sections: { new: section("NEW"), current: section("CURRENT"), overdue: section("OVERDUE") },
    notInAging: notInAging.map((p) => ({ doc: p.doc, date: p.date, area: p.area, name: p.name, unit: p.unit, unitDate: p.unitDate, paid: p.paid, remarks: p.remarks })),
  };
}