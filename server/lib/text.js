// Shared normalisers. The aging PDFs and the SOP have no account number, so an account is
// identified by: customer name + unit purchase date (+ unit model as a tie-breaker).
export const stripAccents = (s) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
export const nname = (s) => stripAccents(String(s || "").toUpperCase()).replace(/[^A-Z]/g, "");
export const nmodel = (s) => String(s || "").toUpperCase().replace(/[^A-Z0-9]/g, "");

export function ndate(s) {
  const m = String(s || "").match(/(\d{1,2})\/(\d{1,2})\/(\d{2,4})/);
  if (!m) return "";
  return `${m[1].padStart(2, "0")}/${m[2].padStart(2, "0")}/${m[3].slice(-2)}`;
}

// "ABABON, JEFF ALLEN (ACH-110CBFT3PWHT 06/19/26) / Combado, Bacong"  ->  parts
export function splitCustomer(text) {
  const t = String(text || "").replace(/\s+/g, " ").trim();
  const i = t.indexOf("(");
  const name = (i >= 0 ? t.slice(0, i) : t.split(" / ")[0]).trim();
  const rest = i >= 0 ? t.slice(i + 1) : "";
  const j = rest.indexOf(")");
  const inside = j >= 0 ? rest.slice(0, j) : rest.split(" / ")[0];
  const after = j >= 0 ? rest.slice(j + 1) : rest.split(" / ").slice(1).join(" / ");
  const address = after.replace(/^\s*\/\s*/, "").trim();
  const unitDate = ndate(inside);
  const unit = inside.replace(/\d{1,2}\/\d{1,2}\/\d{2,4}/, "").trim();
  return { name, unit, unitDate, address, nn: nname(name), model: nmodel(unit) };
}

export function levSim(a, b) {
  if (a === b) return 1;
  if (!a.length || !b.length) return 0;
  let prev = Array.from({ length: b.length + 1 }, (_, k) => k);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let k = 1; k <= b.length; k++) {
      cur[k] = Math.min(prev[k] + 1, cur[k - 1] + 1, prev[k - 1] + (a[i - 1] === b[k - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return 1 - prev[b.length] / Math.max(a.length, b.length);
}

const pad = (n) => String(n).padStart(2, "0");
export const isoUTC = (d) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;

// Aging Oct 4 -> SOP window Oct 5 .. Nov 4 (same day next month, clamped to month end)
export function cutoffWindow(agingISO) {
  const [y, m, d] = agingISO.split("-").map(Number);
  const start = new Date(Date.UTC(y, m - 1, d + 1));
  const lastDay = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  const end = new Date(Date.UTC(y, m, Math.min(d, lastDay)));
  return { start: isoUTC(start), end: isoUTC(end) };
}
