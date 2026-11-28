# Shading tool

```
npm run install:all
npm run dev        # API :4000, web :5173
```

1. Upload the **SOP** (.xls/.xlsx) and the three **aging PDFs** (Current, Overdue, New Accounts).
2. Click **Compare**.
3. Open the New accounts / Current / Overdue tabs. Filter by Paid / Partial / Unpaid. Click a row to see its receipts.

The aging date is read from the PDFs; the SOP window is the next day through the same day next month.
Accounts are matched on customer name + unit purchase date (no account number exists in these reports).
Credit memos (CM / subsidy) are not counted as payments.
Receipts that match no aging account are listed under "Not in aging".

Status: Unpaid = no receipt. Current/New: Paid when the SOP remark says "Full of" an installment, else Partial.
Overdue: Paid when the amount applied to Overdue covers the account's total overdue, else Partial.

## Public hosting (one URL)
```
npm run build   # builds client/dist, installs server deps
npm start       # serves site + API on $PORT (default 4000)
```
Render: Web Service, Build `npm run build`, Start `npm start`. Files are processed in memory and never saved on the server.
The last result is kept in the browser tab (sessionStorage) so a reload keeps it; closing the tab/browser erases it.
