# Automatic FCCS file validation

Open the website and sign in with your production account. The home page is **Automatic validation**. This workflow uses uploaded files and downloads; it does not connect to Oracle or ask for an Oracle password. Custom rules are optional.

## What happens automatically

1. Choose **Source data**, then **Upload and validate**. The server saves the original evidence and checks it in the same transaction. You can upload several source files together.
2. The app checks CSV structure, exact decimal amounts, required values, whitespace, control characters, source identifiers and duplicates. It identifies scenario/year/period combinations and shows signed and absolute totals separately for each entity/currency. These are observed totals, not independent completeness checks.
3. When your application profile is present, it also runs its member, scope, base currency, trial balance, journal, reciprocal intercompany and exchange-rate controls, as applicable. You do not have to create custom rules or press Run validation after each change.
4. Upload independent source control totals and period exchange rates using **File purpose**. Checks rerun when these files change. A missing dependency remains BLOCKED.
5. Findings identify the file, physical line, field and exact difference where available. Download **File inspection report** for all file findings and **Application validation report** for the complete application check.
6. Supported whitespace fixes can be proposed with **Propose safe corrections**. A different approver uses **Review pending corrections** to approve and apply them. The app preserves the original, creates a corrected version and revalidates automatically. It does not guess missing amounts, accounts, rates or balancing entries.
7. Once checks pass, the qualified profile is approved, and pending corrections are resolved, an independent approver selects **Approve and create release**. Download **Load CSV** and **Evidence ZIP**. Only the Load CSV is the integration file.
8. Upload the Load CSV using your configured FCCS Data Exchange integration. After Oracle processes it, export the loaded input cells in the qualified output layout. Back on the home page, select the exact release and upload **FCCS returned input CSV**. Comparison starts automatically and reports each missing, extra, duplicate or different full-dimensional cell, including a difference of 0.01.

## One-time application reference setup

The app can inspect files before setup, but a clean source file cannot establish which members your actual FCCS application accepts. A preparer must import a workbench profile JSON or use **Application setup** to supply the application references. The profile is versioned and independently approved. Raw Oracle metadata ZIPs are not automatically converted into a profile in this release.

Provide the following once, and refresh the profile when FCCS metadata or integration settings change:

- Exact required dimension members and custom dimensions; source column mappings and approved defaults.
- Entity base currencies, account sign conventions, and the trial balance/journal applicability of the source extract.
- For intercompany checks, the no-partner member and reciprocal account pairs. Matching reciprocal balances is not an elimination calculation.
- For FX checks, the reporting currency, account rate types and approved preview rounding policy. Actual FCCS translation and CTA are not computed by this app.
- The Data Exchange column layout, delimiter and Merge/Replace behavior used by your integration.
- A previously accepted source/target pair and a traceable Oracle integration/job reference, to qualify the output format. A different approver reviews this setup.

The existing profile format and exact source/control/rate columns are documented in [FILE_WORKBENCH_GUIDE.md](FILE_WORKBENCH_GUIDE.md). Keep `rules` empty if you do not need additional custom controls. Do not approve the synthetic sample profile as your real application configuration.

## Preparing each close period

Use UTF-8, comma-delimited source CSVs with plain decimal amounts such as `1234.56` and `-1234.56`. Do not include thousands separators, currency symbols or scientific notation. Stable `source_id` and `record_id` values must identify the original records. A filename and row number are not a substitute for source identities.

Before a profile is saved, inspection recognizes canonical field names and their case/space/underscore variants, such as `Data Source` for `data_source`, and `Years` for `year`. Ambiguous headers are blocked. After a profile is saved, the explicit source mapping takes precedence; guessed header mappings never override it. Member names remain case-sensitive and are never guessed from aliases.

Period detection uses the mapped scenario, year, period and entity values. The independent control file determines expected entities when it is available, so an entity missing from the source does not disappear from the checks. Missing or invalid control totals block release. A source-derived total is never automatically substituted for independent controls.

Multiple periods can be inspected together, but a load release supports one scenario/year/period at a time. Use **Manage active files** to deactivate other periods and provide the selected period's own controls and rates. Do not change record IDs merely to hide duplicates.

Uploading the same source filename replaces its active version while retaining history. Different source filenames add active files. Uploading a new rate/control file replaces the active file of that purpose. A batch cannot contain duplicate source names or multiple control/rate files. Deactivation and approved corrections also trigger revalidation after automatic checking has been enabled.

Limits: 2 MB per file, 3 MB and 20 files per browser batch, and 10,000 active source rows. The application supports UTF-8 CSV data and workbench profile JSON; it does not ingest Excel workbooks, PDFs, Oracle metadata ZIPs or compressed data loads. The full inspection download contains all findings; the screen limits file findings to 1,000 and total groups to 100.

## What the results mean

**File checks PASS** means the available file-level checks passed. **Application checks PASS** means the implemented checks for the saved profile and hashed evidence passed. Neither means Oracle has accepted or consolidated the data. Release requirements and the returned-cell comparison are displayed separately so a file-only pass cannot be mistaken for a final Oracle result.

The app cannot establish current Oracle user permissions, read-only or locked cells, dynamic calculations, application valid intersections, custom business-rule behavior or consolidation correctness from source amounts alone. Oracle documents these load validations under [FCCS target application options](https://docs.oracle.com/en/cloud/saas/enterprise-performance-management-common/diepm/integrations_fccs_target_options_100x57824bda.html). Do not disable Oracle validation to obtain a successful load status.

Oracle's [Data Integration workflow](https://docs.oracle.com/en/cloud/saas/financial-consolidation-cloud/agfcc/data_integrations.html) remains the execution step. Keep its job log and exported results as evidence. The input-cell comparison confirms equality only for the selected release scope and supplied extract; it does not attest to every cell in the Oracle application. For consolidated results use **Check consolidated results with approved expectations**, which requires independently approved expected results. No universal 100% FCCS acceptance guarantee is claimed.

## Production hosting

Use [HOSTINGER_GUIDE.md](HOSTINGER_GUIDE.md). The health endpoint must report `mode: production`, `storage: postgresql`, and engine `file-workbench-1.1.0`. A demo banner, demo role selector or `storage: local-demo` means real financial uploads should wait until production settings are applied. A health response only identifies configuration; verify signed-in database access and persistence after redeploy as well.
