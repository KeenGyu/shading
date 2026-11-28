import path from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";
import cors from "cors";
import multer from "multer";
import XLSX from "xlsx";
import { parseAgingPdf } from "./lib/parseAging.js";
import { parseSopRows } from "./lib/parseSop.js";
import { compare } from "./lib/compare.js";
import { parseIcsmsAging, parseIcsmsSop, compareIcsms } from "./lib/icsms.js";

const app = express();
app.use(cors());
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 50 * 1024 * 1024 } });

// multipart: sop (1 file: .xls/.xlsx) + aging (the Current, Overdue and New Accounts PDFs)
app.post("/api/shade", upload.fields([{ name: "sop", maxCount: 1 }, { name: "aging", maxCount: 6 }]), async (req, res) => {
  try {
    const sopFile = req.files?.sop?.[0];
    const agingFiles = req.files?.aging || [];
    if (!sopFile) return res.status(400).json({ error: "Upload the SOP file." });
    if (!agingFiles.length) return res.status(400).json({ error: "Upload at least one aging PDF." });

    const wb = XLSX.read(sopFile.buffer, { type: "buffer", cellDates: true });
    const rows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: true, defval: null });
    const sop = parseSopRows(rows);

    const parsed = [];
    for (const f of agingFiles) parsed.push(await parseAgingPdf(f.buffer, f.originalname));
    const seen = new Set();
    for (const p of parsed) {
      if (seen.has(p.category)) return res.status(400).json({ error: `Two ${p.category} aging PDFs were uploaded. Send one of each.` });
      seen.add(p.category);
    }
    // the New Accounts PDF is titled by month, so take the aging date from the Current/Overdue PDFs
    const agingDate = parsed.map((p) => p.agingDate).filter(Boolean).sort().pop();
    if (!agingDate) return res.status(400).json({ error: "Could not read the 'as of' date from the aging PDFs." });

    res.json(compare({ agingDate, entries: parsed.flatMap((p) => p.entries), sop }));
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: e.message || "Failed to read the files." });
  }
});

// ICSMS: SOP (.xlsx) + one aging .xlsx per area and category (Current / Overdue / New Accounts)
app.post("/api/shade/icsms", upload.fields([{ name: "sop", maxCount: 1 }, { name: "aging", maxCount: 30 }]), (req, res) => {
  try {
    const sopFile = req.files?.sop?.[0];
    const agingFiles = req.files?.aging || [];
    if (!sopFile) return res.status(400).json({ error: "Upload the SOP file." });
    if (!agingFiles.length) return res.status(400).json({ error: "Upload the aging files (Current / Overdue / New Accounts of each area)." });

    const sop = parseIcsmsSop(sopFile.buffer);
    const agings = agingFiles.map((f) => parseIcsmsAging(f.buffer, f.originalname));
    const seen = new Map();
    for (const a of agings) {
      const k = `${a.area}|${a.category}`;
      if (seen.has(k)) return res.status(400).json({ error: `${a.filename} and ${seen.get(k)} are both ${a.area} ${a.category}. Send one of each.` });
      seen.set(k, a.filename);
    }
    res.json(compareIcsms({ agings, sop }));
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: e.message || "Failed to read the files." });
  }
});

// Serve the built website from the same server (one public URL). Nothing is written to disk:
// uploads live in memory only for the length of one request.
const dist = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "client", "dist");
app.use(express.static(dist));
app.get("*", (req, res) => res.sendFile(path.join(dist, "index.html")));

const PORT = process.env.PORT || 4000;
app.listen(PORT, () => console.log(`Shading API on http://localhost:${PORT}`));