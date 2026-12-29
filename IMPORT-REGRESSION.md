# DataPolish import regression report

Baseline commit `b0ea9d0`. Tests ran in an isolated working copy with Node, local Chrome, the bundled ExcelJS and Papa Parse libraries, and synthetic fixtures. No customer workbook was published. Run `npm run build` and `npm test` to repeat the checks. The test command now includes the audit cases.

## Confirmed defects and fixes

- The streaming CSV decoder accepted a file containing bytes 65, 10, 255 and silently substituted a replacement character. The new decoder rejects malformed UTF-8. A separate check rejects NUL-containing data. Save legacy text as UTF-8 CSV before import.
- A single-column table with an empty last row exported as a final line terminator. Reimport returned one record instead of two. Empty fields in one-column exports are now explicitly quoted. The regression covers two consecutive final blanks.

## Coverage and interpretation

| Area | Evidence |
|---|---|
| CSV parsing | 18 combinations of CRLF, LF and CR, final newline present or absent, and stream chunks of 1, 4 or 1,000 bytes. UTF-8 BOM, emoji, Bengali, Japanese, embedded quotes, commas and multiline records were compared with expected values. |
| CSV export | A 5,002-record fixture crosses the 5,000-row writer boundary. All rows were compared. Formula-like text is intentionally prefixed with an apostrophe in CSV. XLSX retained the original strings as text. |
| Excel cells | Numeric, boolean, zero, false, cached dates and percentages, missing formula cache, spreadsheet errors, merged continuations, rich text, links, duplicate headers and unsupported cell values are exercised. Formulas are not recalculated. Cached results can be stale. |
| Reports | A merged title in row one, repeated labels in row two, identifier 0002, zero, false, subtotal, spacer row and cached grand total were checked after reopening the exported workbook. Row one is still the header. Other headings and totals remain in the data and can affect statistics. The exporter creates a new table rather than reproducing report layout. |
| Worksheets | Empty, header-only, hidden and very hidden sheets, previews, selection, independent cleaning histories, cancellation, current-sheet CSV, sheet order and typed Excel export. Explicitly selected hidden sheets export visibly. |
| Browser safety | XLS, XLSM, ODS, TSV, bad UTF-8, corrupt XLSX and inconsistent widths were rejected with feedback. The previous table and step survived. Markup-like data appeared literally. No page errors or HTTP(S) requests were observed in this local scenario. |
| Backward compatibility | Auto Clean, text editing, missing values, dates, duplicate handling, currencies, percentages, multi-column edits, Insights, comparison, Undo/Redo, documentation, mobile UI and production smoke checks. |
| Append and Merge | No user-facing combine operations exist. The browser test checks for their absence. No functional pass is claimed. Merged Excel cells are a separate import case. |

## Limits

This is functional regression coverage, not a security certification. It does not establish safety for every hostile archive, workbook structure, browser, memory limit or spreadsheet program. No Excel macros, external links or formulas were executed. Tests use generated data and library-based round trips, not manual validation in desktop Excel. The site's existing public Auto Sync may publish tracked changes. Deployment was outside the test scope.

## Test evidence

The existing suite passed 21 of 22 checks on its first run. The general Chrome test timed out after five seconds waiting for test.csv during concurrent large-file testing. The unmodified test passed in isolation. The precise cause was not established. Eight added checks passed on the patched build. This totals 30 distinct passing checks across runs, not a single clean combined run.

The strengthened large-file rerun compared five fields in every exported record against expected source data after trimming City. Both headers matched. IDs retained leading zeros and values included Bengali and multiline text.

| Fixture | Import | Trim | Export | Data fields compared |
|---|---:|---:|---:|---:|
| CSV, 250,000 rows | 3.876 s | 2.103 s | 5.658 s | 1,250,000 |
| XLSX, 40,000 rows | 20.387 s | 1.053 s | 48.354 s | 200,000 |

These are single local observations under load, not performance guarantees. Raw logs are kept locally under checks/audit/checks (full.log, retry.log, before.log, after.log, security.log and large-final.log).
