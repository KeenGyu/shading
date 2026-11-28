import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { splitCustomer } from "./text.js";

const NUM = /^\d{1,3}(,\d{3})*\.\d\d$/;
const ENTRY = /^(\d{1,3})\.$/;
// Column headings used to tell which number belongs to which column (by x position).
const HEADS = {
  CURRENT: ["MA", "AMA", "D/P", "Current", "Advance", "Overdue", "PaySum", "DNM", "DNSM", "O/B"],
  OVERDUE: ["AMA", "Overdue", "PaySum", "MA", "O", "1", "31", "61", "91", "MOD", "TOD"],
  NEW: ["MA", "D/P", "Current", "Advance", "Overdue", "PaySum", "DNM", "DNSM", "O/B"],
};
const MONTHS = ["january","february","march","april","may","june","july","august","september","october","november","december"];

async function pageWords(page) {
  const H = page.getViewport({ scale: 1 }).height;
  const tc = await page.getTextContent();
  const words = [];
  for (const it of tc.items) {
    if (!it.str || !it.str.trim()) continue;
    const x = it.transform[4];
    const fs = Math.abs(it.transform[3]) || it.height || 8;
    const top = H - it.transform[5] - fs * 0.8;
    const len = it.str.length, w = it.width || 0;
    for (const m of it.str.matchAll(/\S+/g)) {
      words.push({ text: m[0], x0: x + (w * m.index) / len, x1: x + (w * (m.index + m[0].length)) / len, top });
    }
  }
  return words;
}

// words -> text in reading order (lines clustered by y)
function readingOrder(ws) {
  const sorted = [...ws].sort((a, b) => a.top - b.top || a.x0 - b.x0);
  const lines = [];
  for (const w of sorted) {
    const last = lines[lines.length - 1];
    if (last && Math.abs(last.top - w.top) < 3) last.items.push(w);
    else lines.push({ top: w.top, items: [w] });
  }
  return lines.map((l) => l.items.sort((a, b) => a.x0 - b.x0).map((w) => w.text).join(" ")).join(" ");
}

export async function parseAgingPdf(buffer, filename = "") {
  const pdf = await getDocument({ data: new Uint8Array(buffer), useSystemFonts: true, verbosity: 0 }).promise;
  let category = null, agingDate = null;
  const entries = [];

  for (let p = 1; p <= pdf.numPages; p++) {
    const page = await pdf.getPage(p);
    const words = await pageWords(page);
    const pageText = readingOrder(words);

    if (!category) {
      if (/NEW ACCOUNTS/.test(pageText)) category = "NEW";
      else if (/OVERDUE\s+Page/.test(pageText)) category = "OVERDUE";
      else if (/CURRENT\s+Page/.test(pageText)) category = "CURRENT";
    }
    if (!agingDate) {
      const m = pageText.match(/as of\s+([A-Za-z]+)\s+(\d{1,2}),\s*(\d{4})/i);
      const mi = m ? MONTHS.indexOf(m[1].toLowerCase()) : -1;
      if (m && mi >= 0) agingDate = `${m[3]}-${String(mi + 1).padStart(2, "0")}-${m[2].padStart(2, "0")}`;
    }
    if (!category) continue;

    const hdr = words.find((w) => w.text === "Customers");
    if (!hdr) continue;
    const hdrWords = words.filter((w) => Math.abs(w.top - hdr.top) < 4);
    const cx = {};
    for (const w of hdrWords) if (!(w.text in cx)) cx[w.text] = (w.x0 + w.x1) / 2;
    const dd = hdrWords.find((w) => w.text === "DD");
    if (!dd) continue;
    const leftLimit = dd.x0 - 2;
    const heads = HEADS[category].filter((h) => h in cx);

    let body = words.filter((w) => w.top > hdr.top + 6);
    const gt = body.filter((w) => w.text === "GRAND").map((w) => w.top);
    if (gt.length) body = body.filter((w) => w.top < Math.min(...gt) - 1);

    const starts = body.filter((w) => w.x0 < 60 && ENTRY.test(w.text)).sort((a, b) => a.top - b.top);
    starts.forEach((s, i) => {
      const y0 = s.top - 3;
      const y1 = i + 1 < starts.length ? starts[i + 1].top - 3 : Infinity;
      const blk = body.filter((w) => w.top >= y0 && w.top < y1);
      const left = blk.filter((w) => w.x1 <= leftLimit + 1 && w !== s);
      const nums = {};
      for (const w of blk) {
        if (w.x0 > leftLimit && NUM.test(w.text)) {
          const c = (w.x0 + w.x1) / 2;
          const key = heads.reduce((best, h) => (Math.abs(cx[h] - c) < Math.abs(cx[best] - c) ? h : best), heads[0]);
          (nums[key] ||= []).push(parseFloat(w.text.replace(/,/g, "")));
        }
      }
      const sum = (k) => (nums[k] || []).reduce((a, b) => a + b, 0);
      const cust = splitCustomer(readingOrder(left));
      entries.push({
        category, page: p, no: parseInt(s.text, 10), ...cust,
        // Expected for this cut-off: overdue accounts owe their total overdue (TOD);
        // current / new accounts owe their monthly amortization (MA).
        monthlyDue: sum("MA"),
        overdueAmount: category === "OVERDUE" ? sum("TOD") : sum("Overdue"),
        outstanding: sum("O/B") || sum("O"),
      });
    });
  }
  if (!category) throw new Error(`${filename || "PDF"}: could not tell if this is the Current, Overdue or New Accounts aging.`);
  return { category, agingDate, entries };
}
