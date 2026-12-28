# DataPolish Phase 1 | Cleaning engine

## Scope

This release covers the five modules of Phase 1. It keeps the static application, local browser processing and single-sheet import workflow. No server, account system, telemetry or additional JavaScript dependency is introduced.

## Operating guide

1. Import a CSV or an XLSX containing one worksheet of plain values. Check identifiers in the Original view before making changes.
2. Open Auto Clean and expand Column profiles. The worker reads every row in the current preview. Counts describe the data before the batch. A row can contribute to multiple recommendations. Removing duplicate rows can reduce subsequent counts.
3. Only trimming is preselected. Deselect it when spacing is meaningful. Proposed fills require a user-supplied value. Conversions, missing-marker normalization, fills and removals are opt-in and require confirmation in Auto Clean. No edits run on import.
4. Review Applied steps. Undo reverses a batch and Redo replays it. Removing one step recalculates later steps from the imported rows. Compare shows the differences. Review filters affect the screen only. Exports use the full preview.

## Module decisions

### Auto Clean

Profiles distinguish blanks from possible missing markers and estimate types from nonmissing values. Date inference normally needs at least 60% date matches, with a header hint for named date fields. Numeric inference needs 80% numeric matches. These are heuristics. The profile also flags ambiguous dates, unsupported values in inferred types and conflicting decimal or percentage conventions. Inspect business identifiers manually. A value stored without its original zeros cannot be reconstructed reliably.

### Missing values

Normalize missing markers starts with NULL, N/A, NA, NaN and None. Matching ignores case and surrounding whitespace, and uses entire values. Commas and semicolons separate custom tokens. Remove valid business codes such as NA from the list before applying. The optional marker input also works with custom, mean, median, mode, forward and backward fills and row removal. Mean and median reject mixed units. Missing values with no forward or backward source stay unchanged.

### Duplicates

Full-row matching is exact by default. For business keys, choose Duplicates by selected columns, pick the keys, then Review matches. Incomplete keys stay separate. Normalization compares case, spacing, simple numeric representations and supported ISO dates without editing the source. The amber highlight conservatively flags differing underlying values, including differing spellings. Counts distinguish extra copies from all affected rows. Keep first and Keep last use input order. There is no automatic field merging. Check conflicts before committing a removal.

### Numbers and currency

Choose a decimal point or comma using the examples in the toolbar. Supported input includes international and Indian digit grouping, space grouping, bracket negatives, common currency symbols and selected currency codes. Currency amounts retain their unit. No exchange rates are applied. Percent-marked inputs are divided by 100 once. Bare values can be interpreted as percentage points or fractions. Optional rounding uses 0–12 displayed decimal places. Integers reject fractional values. Invalid and unsafe conversions keep the original value, with counts and an example in Applied steps.

Numeric conversion uses JavaScript numbers and conservative Excel precision guards. It is not an arbitrary-precision accounting engine. Values with more than 15 significant input digits are left as text. Use text for long identifiers, phone numbers and codes. Verify custom Excel number formats separately.

### Dates and export

Mixed dates support year-first, day-first, month-first and English month names. Ambiguous calendar dates require a decision. Use separate steps for columns with different conventions. Time fields use UTC components. Datetime retains midnight, and invalid dates and unsupported offset strings stay unchanged. Excel uses native dates and numeric cells with appropriate display formats. The exporter reopens its generated workbook and checks the values before offering it for download.

CSV stores display text without Excel types. Formula-like text is escaped for spreadsheet safety. Spreadsheet software may infer new types and remove leading zeros when opening a CSV. Use Excel export to retain stored types.

## Verification results

The final isolated production build succeeded. The combined test run passed all 16 tests with zero failures. Ten were existing end-to-end suites and six were added for Phase 1. The first regression run exposed a timing problem in the missing-values test. Waiting for the worker before counting rows resolved it in two standalone runs and the combined run. The original row-count assertion was retained.

The large-file fixtures verified 250,000 CSV and 40,000 Excel records. The typed export fixture reopened the XLSX and checked the original 007 identifier, a 123456.78 rupee amount, a negative dollar amount, 15% stored as 0.15, a leap-day midnight, a mixed-format timestamp, an invalid date retained as text, and a negative integer. The CSV fixture checked the display equivalents. These are sample-based checks.

## Engineering and release checks

- The cleaning rules live in cleaning.js. worker.js runs profiling, comparison, conversion and export outside the UI thread. The main thread receives aggregate profiles and pages of up to 50 rows.
- worker-source.js is a generated bundle for local and static hosting. Rebuild after changing the engine or worker. The existing build command emits deployable files under dist.
- Tests use synthetic data, the vendored spreadsheet libraries, Playwright Core and installed Chrome. Run npm run build and npm test with the development dependencies installed. Browser screenshots go into checks.
- New tests cover missing markers and counts, multi-key conflicts and incomplete keys, numeric notation and unsafe precision, locale inference, percentage scales, typed Excel round trips, CSV contents, cancellation, mobile review and history. Regression tests include 250,000 CSV rows and 40,000 XLSX rows.
- The large-file tests exercise import, trim and export. They do not establish peak memory limits for profiles or worst-case duplicate workloads. Files and export verification can require multiple copies in memory.
- No independent penetration test, full accessibility audit, cross-browser certification, manual desktop Excel validation or exhaustive guarantee against all data loss is implied. Retain source files and review results before business use.
- The public project folder is automatically synced. Keep real datasets, secrets and customer information outside it.

