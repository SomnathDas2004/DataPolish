# Smart Data Quality Intelligence • review build

## 1. Existing functionality reviewed

The baseline was c60bd9b. DataPolish already reads CSV and XLSX in a local worker, handles worksheet selection, records source-row lineage, keeps worksheet-specific history, and provides Auto Clean, basic Insights, import exceptions and verified exports. The existing Git sync task pushes main automatically. This implementation stays on smart-quality-review, with no merge or deployment.

## 2. Features implemented

The scanner runs on every row of the active sheet. It distinguishes blank cells, possible marker codes, duplicate whole rows, empty columns and rows, inconsistent case and category spellings, spacing and invisible characters, mixed formats, invalid and ambiguous dates, numeric formats, mixed units, possible identifiers, email and phone syntax, unresolved imports and statistical outliers.

Critical flags represent failed user-selected checks or unresolved imports. Warnings indicate review candidates, including inferred type mismatches. Informational identifier observations do not count as issues. A flag is counted once per issue category, original data row and column. A record may have several flags. Examples and actions appear in expandable summaries. Inspect opens the affected records in the existing paginated grid.

## 3. Existing features enhanced

Open Insights to start scanning. Subsequent cleaning operations, step removal, Undo and Redo refresh the score for that worksheet. The original is cached until a validation rule changes. Rules are selected in Column details and apply equally to the original and preview. Auto Clean uses the same built-in profiler and shows reasons and estimated counts. Only trim is preselected. User-selected identifier and text rules suppress automatic numeric and date suggestions. Other judgement calls remain manual.

Report CSV and Report XLSX produce separate, active-sheet reports with comparison statistics, dimension weights, column profiles, issue groups, source row lists, unresolved conversions, steps and settings. The first data record below the header is row 1. Reports can contain private samples and replacement text. Keep them local. Normal dataset exports do not include the reports.

## 4. Files

- quality-engine.js adds worker-only scanning, scoring, comparison and reporting.
- build-worker.cjs packages the module into the generated worker-source.js.
- worker.js integrates inspection, scoped rules, suggestions and report actions.
- cleaning.js tracks skipped conversions by source reference.
- app.js handles refresh, issue review and worksheet-local session state.
- explore.js, ui.js, style.css and index.html extend the existing drawer, recommendations and help.
- intelligence.test.cjs and package.json add automated checks to the existing test command.
- SMART-QUALITY.md contains this review report.

## 5. Scoring methodology

| Dimension | Calculation |
|---|---|
| Completeness | Nonblank cells divided by all cells. Whitespace-only cells count as blank. Possible markers are flagged separately until confirmed. |
| Uniqueness | Distinct typed full records divided by rows, for at least two records. Repeated values within a column do not lower the score. If identical business events may legitimately repeat, use the option in Dimensions to exclude uniqueness and redistribute its weight. |
| Consistency | Fraction of nonblank cells without whitespace, category spelling or mixed representation flags. A cell with multiple flags is penalized once. Format ties use first occurrence. |
| Validity | Passing checks divided by assessed cells. Checks cover email syntax, phone syntax (7–15 digits and supported punctuation), dates and supported numeric notation. Unrecoverable Excel flags fail. Blank cells and possible markers are skipped. |

Available dimensions each receive 100 divided by the number available, normally 25%. With no evidence the score is N/A. Structural quality cannot verify factual truth. An explicit rule overrides the original inference for both snapshots. An individual column's valid count is unavailable without a format rule. Outlier flags use 1.5 IQR fences with at least eight observations and do not lower validity. Mixed numerical units and uncertain scales suppress numerical summaries.

The comparison uses stable original rows and column IDs. Newly introduced, resolved, retained and removed flags are distinguished. Changes count surviving cells and rows separately from deletions. Available dimensions have equal weight. Empty rows, empty columns and redundant exact records may improve quality. For other losses, use the lower of the preview and a comparison restoring lost source values while keeping surviving edits. Row and column retention use original counts. A repeat is redundant only if a full identical original survives and repeats are not allowed. Disappearing flags on unchanged cells are reported separately. Percentage points compare displayed scores.

## 6. Interface

The existing Insights drawer now contains a score card, original and preview bars, expandable dimensions and changes, severity labels, issue review, column health, validation controls and separate download actions. Text and percentages accompany colors. Brand assets and theme selection are unchanged.

## 7. Automated tests

Ten new checks include independently specified scores, clean and empty inputs, small samples, markers, repeated values, mixed types, email and phone checks, dates, currency, zero, negatives, identifiers, conversion exceptions, source references, report formats, worksheet isolation, Undo and Redo. The final focused run included the option to allow identical records. All 13 focused tests passed with zero skips, including Auto Clean, exploration and local release checks.

## 8. Regression results

The full npm test run passed 40 of 40 tests with no skips in about 506 seconds, including the 30 existing tests. Large file regression covered 250,000 CSV rows and 40,000 XLSX rows. These import, trim and export tests do not establish scanner capacity at those sizes. The focused run followed the final repeat-handling change. Local logs are checks/intelligence-suite.log and checks/intelligence-final.log.

## 9. Performance

Synthetic six-column inputs used ID, City, Amount, Date, Email and Status. Times in milliseconds show initial scan and rescan after trimming.

| Rows | Full run initial | Full run rescan | Focused initial | Focused rescan |
|---:|---:|---:|---:|---:|
| 1,000 | 143 | 135 | 233 | 198 |
| 5,000 | 791 | 675 | 2,304 | 4,162 |
| 10,000 | 1,609 | 1,653 | 5,043 | 4,718 |
| 50,000 | 10,706 | 8,318 | 16,617 | 10,155 |

## 10. Remaining limitations

- This is a deterministic structural scan, not a comparison to trusted business records. Phone checks do not establish country, reachability or ownership. Email syntax does not verify delivery. The date and number checks use existing supported parse formats.
- The identifier, category, format and outlier checks are heuristic. Small groups are noisy. Blank fields may be optional. Default markers include codes such as NA that may be meaningful. Confirm before normalizing. Markers configured for individual cleaning steps are not a global validation dictionary.
- Counts are issue occurrences rather than unique people or business events. A correction can change which spelling or format is most common. A row that no longer has a prior flag can have a new flag in another category.
- Scanning and export use browser memory. Five-digit row counts can take seconds. Timings are single observations under load, not service guarantees. The benchmark is a direct worker-engine run under Node, excluding file I/O, rendering and the cleaning action. Other tests exercise the UI in Chrome. No capacity guarantee is made for arbitrary file shapes or devices.
- Rules are session-only. Reports cover the active worksheet. CSV cannot retain workbook types. The cleaned Excel file and the separate quality report have different purposes.
- The project remains on the local review branch. Main-only Auto Sync will skip this branch. No authentication, billing, external data service, column combining or splitting, fuzzy matching, or specialized business rules were introduced.

## 11. Outstanding bugs

No known failing assertions after the reported verification. This does not certify all possible datasets, hostile inputs, mobile devices or browsers.

## 12. Recommended next phase

After approval, validate false positives with representative anonymized datasets and agree on acceptable rule defaults, score behavior and scan times before considering production publication. No follow-on phase has been started.
