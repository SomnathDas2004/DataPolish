# DataPolish

[Open DataPolish](https://somnathdas2004.github.io/DataPolish/) · [Workspace](https://somnathdas2004.github.io/DataPolish/#workspace) · [Guide](https://somnathdas2004.github.io/DataPolish/#docs)

DataPolish is a free browser-based tool for cleaning CSV and Excel data and reviewing data quality. Everyone can use every tool and download results without an account, payment or time limit.

## Clean a file

1. Open the workspace. Choose a UTF-8 CSV or XLSX file, or try the sample. For a workbook, choose the worksheets to import.
2. Open Insights for a quality score, column profiles and individual issues. Scores describe structural quality. They cannot verify business facts.
3. Select one or more columns. Choose a cleaning step or review Auto Clean suggestions. Check dates, numbers, identifiers and proposed deletions before applying changes.
4. Use Compare, Undo and Redo to review results. Each worksheet has its own history.
5. Download a cleaned CSV or Excel workbook. Quality reports and import exception reports are separate downloads. Save results before you refresh or close the tab.

## Privacy

The browser reads and processes your file locally. The app does not send datasets, filenames, scores or cleaning history to a server. A web worker runs the cleaning engine. The parsers and other runtime assets are included in the site. There is no account database, analytics script, tracking cookie or external API in this build.

The host receives normal web requests when you load the site. Its own logging and retention policies apply. The app remembers your theme when browser storage is available and works without that storage. Data in the open workspace is lost on refresh. Files you download remain wherever you save them. Reports can include sample data, original values, and replacement text. Review them before sharing.

## Limits

Processing speed and capacity depend on the browser, available memory and workbook complexity. Use a copy of your data. Check import warnings and verify exported values. DataPolish produces clean tables and does not preserve every workbook feature or recalculate Excel formulas.

## Local build and verification

Open index.html for local use, or use a static web server. For development use Node.js 22, npm and an installed Google Chrome browser for the automated tests.

```sh
npm ci
npm test
npm run build
```

The worker build combines local Papa Parse, ExcelJS and the cleaning, quality and import engines into worker-source.js. Regenerate and commit this file whenever those inputs change. The only npm dependency is the development browser test driver. No environment variables, server credentials or backend setup are required.

## Static hosting

Run the complete test suite before publishing. Use a clean dist directory. The build rejects unexpected files to avoid publishing stale assets. Deploy only the generated dist contents when using a build-based host. vercel.json already selects the build command and output directory. For GitHub Pages serving the repository root, ensure the tested generated worker is committed. All site assets use relative paths so a project subdirectory works.

Keep local data and credentials out of Git, including sample spreadsheets with private values. GitHub Pages may expose committed files outside the built site. Use a review branch for changes and merge to the publishing branch only after the release checks pass.
