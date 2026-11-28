import { Fragment, useEffect, useMemo, useState } from "react";
import { exportXlsx } from "./exportExcel.js";

const TABS = [
  { id: "new", label: "New accounts", due: "Monthly due" },
  { id: "current", label: "Current", due: "Monthly due" },
  { id: "overdue", label: "Overdue", due: "Total overdue" },
  { id: "notInAging", label: "Not in aging" },
];
// net advance = advance less the advance rebate (worked out here so it never depends on the server version)
const netAdv = (x) => Math.max((x.advance || 0) - (x.advanceRebate || 0), 0);
const THEMES = [
  { id: "light", label: "Light" },
  { id: "dark", label: "Dark" },
  { id: "pink", label: "Pink" },
];
// Only the theme choice is remembered between visits; SOP/aging data never is.
const initialTheme = () => {
  try {
    const t = localStorage.getItem("shading-theme");
    if (THEMES.some((x) => x.id === t)) return t;
  } catch { /* storage blocked */ }
  return window.matchMedia?.("(prefers-color-scheme: dark)").matches ? "dark" : "light";
};
const STATUS = { paid: "Paid", partial: "Partial", unpaid: "Unpaid" };

const peso = (n) => (n ? n.toLocaleString("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : "—");
const day = (iso) => (iso ? new Date(iso + "T00:00:00").toLocaleDateString("en-US", { month: "short", day: "numeric" }) : "—");
const longDay = (iso) => new Date(iso + "T00:00:00").toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });

function FilePick({ label, hint, accept, multiple, files, onChange }) {
  return (
    <label className="pick">
      <span className="pick-label">{label}</span>
      <span className="pick-hint">{hint}</span>
      <input type="file" accept={accept} multiple={multiple} onChange={(e) => onChange([...e.target.files])} />
      <span className="pick-files">
        <span title={files.map((f) => f.name).join(", ")}>{files.length > 3 ? `${files.length} files selected` : files.length ? files.map((f) => f.name).join(", ") : "Choose file" + (multiple ? "s" : "")}</span>
      </span>
    </label>
  );
}

// Survives a page reload but not closing the tab/browser: sessionStorage is wiped by the browser when the tab closes.
const KEY = "shading-session";
const loadSaved = () => { try { return JSON.parse(sessionStorage.getItem(KEY)) || {}; } catch { return {}; } };

export default function App() {
  const saved = useMemo(loadSaved, []);
  const [sop, setSop] = useState([]);
  const [aging, setAging] = useState([]);
  const [system, setSystem] = useState(saved.system || null);   // "bms" | "icsms"
  const [area, setArea] = useState(saved.area || "all");
  const [result, setResult] = useState(saved.result || null);
  const [tab, setTab] = useState(saved.tab || "current");
  const [filter, setFilter] = useState(saved.filter || "all");
  const [q, setQ] = useState(saved.q || "");
  const [open, setOpen] = useState(() => new Set(saved.open || []));
  const [sel, setSel] = useState(saved.sel || null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [theme, setTheme] = useState(initialTheme);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try { localStorage.setItem("shading-theme", theme); } catch { /* ignore */ }
  }, [theme]);

  const run = async () => {
    setBusy(true); setError("");
    try {
      const fd = new FormData();
      fd.append("sop", sop[0]);
      aging.forEach((f) => fd.append("aging", f));
      const res = await fetch(system === "icsms" ? "/api/shade/icsms" : "/api/shade", { method: "POST", body: fd });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Could not compare the files.");
      setResult(json); setTab("current"); setFilter("all"); setQ(""); setOpen(new Set()); setSel(null); setArea("all");
    } catch (e) { setError(e.message); } finally { setBusy(false); }
  };

  useEffect(() => {
    try {
      if (!result && !system) sessionStorage.removeItem(KEY);
      else sessionStorage.setItem(KEY, JSON.stringify({ system, area, result, tab, filter, q, sel, open: [...open] }));
    } catch { /* storage full or blocked: keep working in memory only */ }
  }, [system, area, result, tab, filter, q, sel, open]);

  const ics = system === "icsms";
  const inArea = (arr) => (area === "all" ? arr : arr.filter((a) => a.area === area));
  const list = useMemo(() => (result ? inArea(result.sections[tab] || []) : []), [result, tab, area]);
  const keyOf = (a) => `${tab}-${a.area || ""}-${a.no}`;
  const cols = ics ? 13 : 12;
  const resetSystem = () => { setSystem(null); setResult(null); setSop([]); setAging([]); setError(""); setArea("all"); setSel(null); setOpen(new Set()); };
  const counts = useMemo(() => {
    const c = { all: list.length, paid: 0, partial: 0, unpaid: 0 };
    list.forEach((a) => { c[a.status] = (c[a.status] || 0) + 1; });
    return c;
  }, [list]);
  const shown = useMemo(() => {
    const n = q.trim().toLowerCase();
    return list.filter((a) => (filter === "all" || a.status === filter) && (!n || a.name.toLowerCase().includes(n) || (a.address || "").toLowerCase().includes(n)));
  }, [list, filter, q]);
  const tabInfo = TABS.find((t) => t.id === tab);
  const toggle = (k) => setOpen((s) => { const n = new Set(s); n.has(k) ? n.delete(k) : n.add(k); return n; });

  // Up / Down arrows move the selection to the previous / next paid or partial account, like a click
  useEffect(() => {
    if (tab === "notInAging") return;
    const onKey = (e) => {
      if ((e.key !== "ArrowDown" && e.key !== "ArrowUp") || e.altKey || e.ctrlKey || e.metaKey) return;
      if (/^(INPUT|TEXTAREA|SELECT)$/.test(e.target?.tagName || "") || !shown.length) return;
      e.preventDefault();
      const keys = shown.map(keyOf);
      const dir = e.key === "ArrowDown" ? 1 : -1;
      const i = keys.indexOf(sel);
      // step in the arrow's direction, skipping unpaid accounts (a clicked unpaid row still moves on from its position)
      let next = i < 0 ? (dir === 1 ? 0 : shown.length - 1) : i + dir;
      while (next >= 0 && next < shown.length && shown[next].status === "unpaid") next += dir;
      if (next < 0 || next >= shown.length || keys[next] === sel) return;
      setSel(keys[next]);
      setOpen((s) => {
        const n = new Set(s);
        if (sel) n.delete(sel);                                 // close the receipts of the row we left
        if (shown[next].payments.length) n.add(keys[next]);     // open receipts of the new row, same as a click
        return n;
      });
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [shown, sel, tab]);

  // keep the selected row visible while moving with the keyboard
  useEffect(() => {
    if (sel) document.querySelector(`tr[data-key="${sel}"]`)?.scrollIntoView({ block: "nearest" });
  }, [sel]);

  return (
    <main>
      <header>
        <div className="head-row">
          <div>
            <h1>Shading{system && <span className="sys-badge">{system.toUpperCase()}</span>}</h1>
            <p>Upload the SOP and the aging. The tool shows which accounts in the aging paid during the SOP cut-off.</p>
          </div>
          <div className="themes" role="group" aria-label="Theme">
            {system && <button className="switch" onClick={resetSystem}>Change system</button>}
            {THEMES.map((t) => (
              <button key={t.id} className={theme === t.id ? "on" : ""} aria-pressed={theme === t.id} onClick={() => setTheme(t.id)}>{t.label}</button>
            ))}
          </div>
        </div>
      </header>

      {!system ? (
        <section className="chooser">
          <h2>Which system are the reports from?</h2>
          <div className="choices">
            <button className="choice" onClick={() => setSystem("bms")}>
              <strong>BMS</strong>
              <span>SOP (.xls / .xlsx) + aging PDFs: Current, Overdue, New Accounts</span>
            </button>
            <button className="choice" onClick={() => setSystem("icsms")}>
              <strong>ICSMS</strong>
              <span>SOP (.xlsx) + aging .xlsx per area: Current, Overdue, New Accounts. Results are split by area.</span>
            </button>
          </div>
        </section>
      ) : (
        <section className="uploads">
          <FilePick label="SOP" hint={ics ? "Summary of payments (.xlsx)" : "Summary of payments (.xls or .xlsx)"} accept=".xls,.xlsx" files={sop} onChange={setSop} />
          {ics
            ? <FilePick label="Aging" hint="All areas: Current, Overdue and New Accounts (.xlsx). Select them all at once." accept=".xls,.xlsx" multiple files={aging} onChange={setAging} />
            : <FilePick label="Aging" hint="Current, Overdue and New Accounts PDFs" accept=".pdf" multiple files={aging} onChange={setAging} />}
          <div className="run">
            <button disabled={!sop.length || !aging.length || busy} onClick={run}>{busy ? "Comparing…" : "Compare"}</button>
            {error && <span className="error" role="alert">{error}</span>}
          </div>
        </section>
      )}

      {result && (
        <>
          <p className="window">
            Aging as of <strong>{longDay(result.agingDate)}</strong>. SOP cut-off <strong>{longDay(result.window.start)}</strong> to <strong>{longDay(result.window.end)}</strong>.
            {result.ignoredOutsideWindow > 0 && ` ${result.ignoredOutsideWindow} receipts dated outside the cut-off were ignored.`}
          </p>

          {ics && result.areas && (
            <div className="areas" role="group" aria-label="Area">
              {["all", ...result.areas].map((a) => {
                const n = a === "all" ? null : ["new", "current", "overdue"].reduce((t, k) => t + result.sections[k].filter((x) => x.area === a).length, 0);
                return (
                  <button key={a} className={`chip ${area === a ? "on" : ""}`} onClick={() => { setArea(a); setFilter("all"); setSel(null); setOpen(new Set()); }}>
                    {a === "all" ? "All areas" : a.replace("AREA ", "Area ")}{n != null && <span className="n-badge">{n}</span>}
                  </button>
                );
              })}
            </div>
          )}
          {ics && result.files && (
            <details className="files-read">
              <summary>{result.files.length} aging files read</summary>
              <ul>{result.files.map((f) => <li key={f.name}>{f.name}: {f.area.replace("AREA ", "Area ")} {f.category.toLowerCase()}, {f.rows} accounts</li>)}</ul>
            </details>
          )}

          <div className="tabs" role="tablist">
            {TABS.map((t) => (
              <button key={t.id} role="tab" aria-selected={tab === t.id} className={tab === t.id ? "on" : ""}
                onClick={() => { setTab(t.id); setFilter("all"); setQ(""); }}>
                {t.label} <span className="n-badge">{t.id === "notInAging" ? inArea(result.notInAging).length : inArea(result.sections[t.id]).length}</span>
              </button>
            ))}
            <button className="ghost right" onClick={() => exportXlsx(result)}>Download Excel</button>
          </div>

          {tab === "notInAging" ? (
            <div className="tablewrap">
              <p className="note">Receipts in the SOP that match no account in the aging. Most are downpayments on units released after the aging date.</p>
              <table>
                <thead><tr><th>Receipt</th><th>Date</th>{ics && <th>Area</th>}<th>Customer</th><th>Unit</th><th>Unit date</th><th className="n">Paid</th><th>Remarks</th></tr></thead>
                <tbody>
                  {inArea(result.notInAging).map((p) => (
                    <tr key={p.doc + p.date}><td className="mono">{p.doc}</td><td>{day(p.date)}</td>{ics && <td>{p.area}</td>}<td>{p.name}</td><td>{p.unit}</td><td>{p.unitDate}</td><td className="n">{peso(p.paid)}</td><td>{p.remarks}</td></tr>
                  ))}
                  {!inArea(result.notInAging).length && <tr><td colSpan={ics ? 8 : 7} className="empty">Every receipt matched an account in the aging.</td></tr>}
                </tbody>
              </table>
            </div>
          ) : (
            <>
              <div className="toolbar">
                <div className="chips">
                  {["all", "paid", "partial", "unpaid"].map((f) => (
                    <button key={f} className={`chip ${f} ${filter === f ? "on" : ""}`} onClick={() => setFilter(f)}>
                      {f === "all" ? "All" : STATUS[f]} <span className="n-badge">{counts[f]}</span>
                    </button>
                  ))}
                </div>
                <input className="search" placeholder="Search name or address" value={q} onChange={(e) => setQ(e.target.value)} />
              </div>

              <div className="tablewrap">
                <table className={ics ? "has-area" : ""}>
                  <thead>
                    <tr><th>No.</th>{ics && <th>Area</th>}<th>Customer</th><th>Unit</th><th>Unit date</th><th>Address</th><th className="n">{tabInfo.due}</th><th>Status</th><th className="n">Paid</th><th className="n">To advance</th><th className="n">Advance rebate</th><th className="n">Net advance</th><th>Last payment</th></tr>
                  </thead>
                  <tbody>
                    {shown.map((a) => {
                      const k = keyOf(a);
                      const can = a.payments.length > 0;
                      return (
                        <Fragment key={k}>
                          <tr data-key={k} className={`${a.status} clickable ${sel === k ? "selected" : ""}`} aria-selected={sel === k}
                            onClick={() => { setSel(sel === k ? null : k); if (can) toggle(k); }}>
                            <td>{a.no}</td>{ics && <td>{a.area.replace("AREA ", "Area ")}</td>}<td>{a.name}</td><td>{a.unit}</td><td>{a.unitDate}</td><td>{a.address}</td>
                            <td className="n">{peso(a.expected)}</td><td>{STATUS[a.status]}</td>
                            <td className="n">{peso(a.paid)}</td><td className="n">{peso(a.advance)}</td><td className="n">{peso(a.advanceRebate)}</td><td className="n">{peso(netAdv(a))}</td><td>{day(a.lastPayment)}{a.payments.length > 1 ? ` (${a.payments.length} receipts)` : ""}</td>
                          </tr>
                          {open.has(k) && (
                            <tr className="detail"><td colSpan={cols}>
                              <table className="inner">
                                <thead><tr><th>Receipt</th><th>Date</th><th className="n">Paid</th><th className="n">To overdue</th><th className="n">To current</th><th className="n">To advance</th><th className="n">Rebate</th><th className="n">Advance rebate</th><th className="n">Net advance</th><th>SOP remarks</th></tr></thead>
                                <tbody>{a.payments.map((p) => (
                                  <tr key={p.doc}><td className="mono">{p.doc}</td><td>{day(p.date)}</td><td className="n">{peso(p.paid)}</td><td className="n">{peso(p.overdue)}</td><td className="n">{peso(p.current)}</td><td className="n">{peso(p.advance)}</td><td className="n">{peso(p.rebate)}</td><td className="n">{peso(p.advanceRebate)}</td><td className="n">{peso(netAdv(p))}</td><td>{p.remarks}</td></tr>
                                ))}</tbody>
                              </table>
                            </td></tr>
                          )}
                        </Fragment>
                      );
                    })}
                    {!shown.length && <tr><td colSpan={cols} className="empty">No accounts match this filter.</td></tr>}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </>
      )}
    </main>
  );
}