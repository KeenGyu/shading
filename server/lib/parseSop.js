import { splitCustomer, isoUTC } from "./text.js";

const num = (v) => (typeof v === "number" ? v : parseFloat(String(v ?? "").replace(/[^0-9.\-]/g, "")) || 0);

function toISO(v) {
  if (v instanceof Date) return isoUTC(new Date(v.getTime() + 12 * 3600e3)); // +12h absorbs timezone drift from .xls dates
  const m = String(v ?? "").match(/(\d{4})-(\d{2})-(\d{2})/) || null;
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  const d = String(v ?? "").match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  return d ? `${d[3]}-${d[1].padStart(2, "0")}-${d[2].padStart(2, "0")}` : "";
}

// rows = sheet as array-of-arrays. Finds the "Document #" header row, then reads data rows.
export function parseSopRows(rows) {
  const h = rows.findIndex((r) => String(r?.[0] ?? "").trim().toLowerCase().startsWith("document"));
  if (h < 0) throw new Error("SOP file: could not find the 'Document #' header row.");
  const col = {};
  rows[h].forEach((c, i) => { if (c != null && String(c).trim()) col[String(c).trim().toLowerCase()] = i; });
  const need = ["date", "dp", "amount", "overdue", "current", "advance"];
  for (const k of need) if (!(k in col)) throw new Error(`SOP file: missing column "${k}".`);

  const out = [];
  for (const r of rows.slice(h + 1)) {
    const doc = String(r?.[0] ?? "").trim();
    if (!doc || /grand total/i.test(doc)) continue;
    // the customer text sits one cell left of its header (merged cells): take the first "NAME (UNIT ..." cell
    const custCell = r.find((c, i) => i > col.date && typeof c === "string" && c.includes("("));
    if (!custCell) continue;
    const remarks = r.slice(col.advance + 1).find((c) => typeof c === "string" && c.trim()) || "";
    out.push({
      doc, date: toISO(r[col.date]), raw: custCell.trim(), ...splitCustomer(custCell),
      rebate: num(r[col.rebate]), dp: num(r[col.dp]), amount: num(r[col.amount]),
      overdue: num(r[col.overdue]), current: num(r[col.current]), advance: num(r[col.advance]),
      remarks: remarks.trim(),
    });
  }
  return out;
}
