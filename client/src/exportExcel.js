// Styled Excel export (navy banner, indigo header, zebra rows, status chips, summary bar).
// Uses ExcelJS because SheetJS community edition cannot write cell styles.

const C = {
  navy: "0E1A4F", indigo: "2B2E8C", indigoSoft: "3A3FA6", altRow: "EEF2FC", grid: "CBD3EE",
  text: "1B2559", lav: "B9C0F0", white: "FFFFFF",
  paid: { bg: "D8F3DC", fg: "1B8A3C", label: "✔ Paid", bright: "49D17D" },
  partial: { bg: "FFF1CC", fg: "B86E00", label: "! Partial", bright: "FFB938" },
  unpaid: { bg: "FDE0E0", fg: "C62828", label: "✖ Unpaid", bright: "FF6B6B" },
};
const FONT = "Calibri";
const PESO = '"₱"#,##0.00';
const argb = (hex) => ({ argb: "FF" + hex });
const solid = (hex) => ({ type: "pattern", pattern: "solid", fgColor: argb(hex) });
const line = (hex, style = "thin") => ({ style, color: argb(hex) });
const isoDate = (iso) => (iso ? new Date(iso + "T00:00:00Z") : null);
const netAdv = (x) => Math.max((x.advance || 0) - (x.advanceRebate || 0), 0);
const colLetter = (n) => { let s = ""; while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); } return s; };

const SECTIONS = [
  { id: "new", name: "New accounts", due: "Monthly Due" },
  { id: "current", name: "Current", due: "Monthly Due" },
  { id: "overdue", name: "Overdue", due: "Total Overdue" },
];

const accountColumns = (due) => [
  { h: "No.", w: 7, align: "center" },
  { h: "Customer", w: 30 },
  { h: "Unit", w: 22 },
  { h: "Unit Date", w: 12, align: "center" },
  { h: "Address", w: 36, wrap: true },
  { h: due, w: 14, fmt: PESO, align: "right" },
  { h: "Status", w: 14, status: true },
  { h: "Paid", w: 14, fmt: PESO, align: "right" },
  { h: "To Advance", w: 13, fmt: PESO, align: "right" },
  { h: "Advance Rebate", w: 14, fmt: PESO, align: "right" },
  { h: "Net Advance", w: 14, fmt: PESO, align: "right" },
  { h: "Last Payment", w: 14, fmt: "yyyy-mm-dd", align: "center" },
  { h: "Receipts", w: 20, wrap: true },
  { h: "Remarks", w: 44, wrap: true },
];
const accountRow = (a) => [
  a.no, a.name, a.unit, a.unitDate, a.address, a.expected || 0, a.status, a.paid || 0,
  a.advance || null, a.advanceRebate || 0, netAdv(a), isoDate(a.lastPayment),
  a.payments.map((p) => p.doc).join("\n"), a.payments.map((p) => p.remarks).join("\n"),
];
const receiptColumns = [
  { h: "No.", w: 7, align: "center" },
  { h: "Receipt", w: 16 },
  { h: "Date", w: 13, fmt: "yyyy-mm-dd", align: "center" },
  { h: "Customer", w: 30 },
  { h: "Unit", w: 22 },
  { h: "Unit Date", w: 12, align: "center" },
  { h: "Paid", w: 14, fmt: PESO, align: "right" },
  { h: "Remarks", w: 52, wrap: true },
];

const HEADER_ROW = 5, FIRST = 6;

function addSheet(wb, { name, title, subtitle, columns, rows, summary, brand, updated }) {
  const n = columns.length;
  const ws = wb.addWorksheet(name, {
    properties: { tabColor: argb(C.indigo) },
    views: [{ showGridLines: false, state: "frozen", ySplit: HEADER_ROW }],
    pageSetup: { orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0, margins: { left: 0.3, right: 0.3, top: 0.4, bottom: 0.4, header: 0.2, footer: 0.2 } },
  });
  columns.forEach((c, i) => { ws.getColumn(i + 1).width = c.w; });
  ws.pageSetup.printTitlesRow = `${HEADER_ROW}:${HEADER_ROW}`;

  // ---- banner (rows 1-3) ----
  [32, 26, 22].forEach((h, i) => { ws.getRow(i + 1).height = h; });
  for (let r = 1; r <= 3; r++) for (let c = 1; c <= n; c++) ws.getCell(r, c).fill = solid(C.navy);
  const rb = n <= 8 ? 2 : 3;                         // columns used by the "Last Updated" block
  const titleEnd = n - rb;
  ws.mergeCells(1, 1, 2, titleEnd);
  Object.assign(ws.getCell(1, 1), {
    value: title,
    font: { name: FONT, size: 22, bold: true, color: argb(C.white) },
    alignment: { vertical: "bottom", horizontal: "left", indent: 1 },
  });
  ws.mergeCells(3, 1, 3, titleEnd);
  Object.assign(ws.getCell(3, 1), {
    value: subtitle,
    font: { name: FONT, size: 13, bold: true, color: argb(C.white) },
    alignment: { vertical: "top", horizontal: "left", indent: 1 },
  });
  ws.mergeCells(1, n - rb + 1, 1, n);
  Object.assign(ws.getCell(1, n - rb + 1), {
    value: "Last Updated",
    font: { name: FONT, size: 10, color: argb(C.lav) },
    alignment: { vertical: "bottom", horizontal: "center" },
  });
  ws.mergeCells(2, n - rb + 1, 3, n);
  Object.assign(ws.getCell(2, n - rb + 1), {
    value: updated,
    font: { name: FONT, size: 15, bold: true, color: argb(C.white) },
    alignment: { vertical: "top", horizontal: "center" },
  });
  for (let r = 1; r <= 3; r++) ws.getCell(r, n - rb + 1).border = { left: line(C.lav) };

  // ---- spacer + header (rows 4-5) ----
  ws.getRow(4).height = 8;
  ws.getRow(HEADER_ROW).height = 34;
  columns.forEach((c, i) => {
    const cell = ws.getCell(HEADER_ROW, i + 1);
    cell.value = c.h;
    cell.fill = solid(C.indigo);
    cell.font = { name: FONT, size: 11, bold: true, color: argb(C.white) };
    cell.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
    cell.border = { left: line(C.indigoSoft), right: line(C.indigoSoft) };
  });

  // ---- data ----
  const hasRows = rows.length > 0;
  rows.forEach((vals, i) => {
    const r = FIRST + i;
    const bg = i % 2 ? C.altRow : C.white;
    let lines = 1;
    columns.forEach((c, k) => {
      const cell = ws.getCell(r, k + 1);
      let v = vals[k];
      if (v === "" || v === undefined) v = null;
      cell.value = v;
      cell.fill = solid(bg);
      cell.font = { name: FONT, size: 11, color: argb(C.text) };
      cell.alignment = { vertical: "middle", horizontal: c.align || "left", wrapText: !!c.wrap, indent: c.align ? 0 : 1 };
      if (c.fmt) cell.numFmt = c.fmt;
      cell.border = {
        top: line(C.grid), bottom: line(C.grid),
        left: k === 0 ? line(C.indigoSoft) : undefined, right: k === n - 1 ? line(C.indigoSoft) : undefined,
      };
      if (c.status && STATUS_STYLE[v]) {
        const s = STATUS_STYLE[v];
        cell.value = s.label;
        cell.fill = solid(s.bg);
        cell.font = { name: FONT, size: 11, bold: true, color: argb(s.fg) };
        cell.alignment = { vertical: "middle", horizontal: "center" };
        const inset = line(bg, "medium");           // same colour as the row => looks like a chip
        cell.border = { top: inset, bottom: inset, left: inset, right: inset };
      }
      if (c.wrap && typeof v === "string") {
        const per = Math.max(Math.floor(c.w * 1.05), 8);
        lines = Math.max(lines, v.split("\n").reduce((s, part) => s + Math.max(1, Math.ceil(part.length / per)), 0));
      }
    });
    ws.getRow(r).height = Math.max(22, lines * 15 + 6);
  });
  if (!hasRows) {
    ws.mergeCells(FIRST, 1, FIRST, n);
    Object.assign(ws.getCell(FIRST, 1), {
      value: "Nothing to show here.", font: { name: FONT, size: 11, italic: true, color: argb(C.text) },
      alignment: { horizontal: "center", vertical: "middle" }, border: { bottom: line(C.indigoSoft), left: line(C.indigoSoft), right: line(C.indigoSoft) },
    });
    ws.getRow(FIRST).height = 28;
  }
  const last = hasRows ? FIRST + rows.length - 1 : FIRST;
  const bottom = line(C.indigoSoft, "medium");
  for (let c = 1; c <= n; c++) { const cell = ws.getCell(last, c); cell.border = { ...cell.border, bottom }; }
  ws.autoFilter = { from: { row: HEADER_ROW, column: 1 }, to: { row: last, column: n } };

  // ---- summary bar ----
  const s1 = last + 2, s2 = last + 3;
  ws.getRow(last + 1).height = 10;
  ws.getRow(s1).height = 22; ws.getRow(s2).height = 34;
  for (let r = s1; r <= s2; r++) for (let c = 1; c <= n; c++) ws.getCell(r, c).fill = solid(C.navy);
  summary(ws, { s1, s2, last, hasRows }).forEach((b, idx) => {
    ws.mergeCells(s1, b.from, s1, b.to);
    ws.mergeCells(s2, b.from, s2, b.to);
    const top = ws.getCell(s1, b.from), num = ws.getCell(s2, b.from);
    top.value = b.label;
    top.font = { name: FONT, size: 12, bold: true, color: argb(b.color || C.white) };
    top.alignment = { horizontal: "center", vertical: "bottom" };
    num.value = b.formula ? { formula: b.formula, result: b.result } : b.result;
    num.font = { name: FONT, size: 22, bold: true, color: argb(C.white) };
    num.alignment = { horizontal: "center", vertical: "middle" };
    if (b.fmt) num.numFmt = b.fmt;
    if (b.fill) for (let c = b.from; c <= b.to; c++) for (let r = s1; r <= s2; r++) ws.getCell(r, c).fill = solid(b.fill);
    if (idx > 0) for (let r = s1; r <= s2; r++) ws.getCell(r, b.from).border = { left: line(C.indigoSoft) };
  });
  ws.mergeCells(s1, brand.from, s2, brand.to);
  Object.assign(ws.getCell(s1, brand.from), {
    value: { richText: [
      { text: " SHADING\n", font: { name: FONT, size: 13, bold: true, italic: true, color: argb(C.white) } },
      { text: "Organized. Efficient. Professional.", font: { name: FONT, size: 10, italic: true, color: argb(C.lav) } },
    ] },
    alignment: { horizontal: "right", vertical: "middle", wrapText: true, indent: 1 },
  });
  return ws;
}

const STATUS_STYLE = { paid: C.paid, partial: C.partial, unpaid: C.unpaid };

export async function buildWorkbook(result, now = new Date()) {
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  wb.creator = "Shading tool";
  wb.created = now;
  const updated = now.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
  const sub = "SHADING";

  const ics = result.system === "icsms";
  const areaNo = (a) => String(a).replace(/\D/g, "");
  // ICSMS: one set of sheets per area (A1 Current, A1 Overdue, ...). BMS: one sheet per section.
  const groups = ics
    ? (result.areas || []).flatMap((area) => SECTIONS.map((sec) => ({ sec, area, list: (result.sections[sec.id] || []).filter((a) => a.area === area) }))).filter((g) => g.list.length)
    : SECTIONS.map((sec) => ({ sec, area: null, list: result.sections[sec.id] || [] }));

  for (const { sec, area, list } of groups) {
    const columns = accountColumns(sec.due);
    const cnt = (s) => list.filter((a) => a.status === s).length;
    const rng = (col) => `${colLetter(col)}${FIRST}:${colLetter(col)}${FIRST + list.length - 1}`;
    addSheet(wb, {
      name: area ? `A${areaNo(area)} ${sec.name}` : sec.name, title: "Customer & Unit Records", subtitle: area ? `${sub} · ${area}` : sub, columns, updated,
      rows: list.map(accountRow),
      brand: { from: 12, to: 14 },
      summary: ({ hasRows }) => [
        { from: 1, to: 3, label: "Total Customers", result: list.length, formula: hasRows ? `COUNTA(${rng(2)})` : null, fill: C.indigo },
        { from: 4, to: 5, label: C.paid.label, color: C.paid.bright, result: cnt("paid"), formula: hasRows ? `COUNTIF(${rng(7)},"${C.paid.label}")` : null },
        { from: 6, to: 8, label: C.partial.label, color: C.partial.bright, result: cnt("partial"), formula: hasRows ? `COUNTIF(${rng(7)},"${C.partial.label}")` : null },
        { from: 9, to: 11, label: C.unpaid.label, color: C.unpaid.bright, result: cnt("unpaid"), formula: hasRows ? `COUNTIF(${rng(7)},"${C.unpaid.label}")` : null },
      ],
    });
  }

  const nia = result.notInAging || [];
  const recCols = ics ? [...receiptColumns.slice(0, 3), { h: "Area", w: 10, align: "center" }, ...receiptColumns.slice(3)] : receiptColumns;
  const paidL = colLetter(recCols.findIndex((c) => c.h === "Paid") + 1);
  const rngP = `${paidL}${FIRST}:${paidL}${FIRST + nia.length - 1}`;
  addSheet(wb, {
    name: "Not in aging", title: "Receipts Not in Aging", subtitle: sub, columns: recCols, updated,
    rows: nia.map((p, i) => (ics
      ? [i + 1, p.doc, isoDate(p.date), (p.area || "").replace("AREA ", "Area "), p.name, p.unit, p.unitDate, p.paid || 0, p.remarks]
      : [i + 1, p.doc, isoDate(p.date), p.name, p.unit, p.unitDate, p.paid || 0, p.remarks])),
    brand: { from: recCols.length - 2, to: recCols.length },
    summary: ({ hasRows }) => [
      { from: 1, to: 3, label: "Total Receipts", result: nia.length, formula: hasRows ? `COUNTA(B${FIRST}:B${FIRST + nia.length - 1})` : null, fill: C.indigo },
      { from: 4, to: 5, label: "Total Paid", color: C.paid.bright, result: nia.reduce((s, p) => s + (p.paid || 0), 0), formula: hasRows ? `SUM(${rngP})` : null, fmt: PESO },
    ],
  });
  return wb;
}

export async function exportXlsx(result) {
  const wb = await buildWorkbook(result);
  const buf = await wb.xlsx.writeBuffer();
  const blob = new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = `shading_${result.system === "icsms" ? "icsms_" : ""}${result.agingDate}.xlsx`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}