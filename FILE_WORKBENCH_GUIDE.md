# Operate the file-based FCCS workbench

The web app validates and prepares files. You load them through your own Data Exchange integration and run FCCS processing in Oracle. You then return output files here for a separate comparison. No Oracle account or connection is configured in this web app.

## First test: about ten minutes

1. Start the application and open it in a browser. Leave the identity at **Demo preparer**.
2. On **Close overview**, click **Load synthetic example**. This saves eight synthetic records, independent coverage totals, rate evidence, and golden files. The first source row deliberately has ` Cash` instead of `Cash`.
3. Open **Application setup**. Scroll to **Qualify & approve this version**. Enter `Synthetic sample qualification only` and click **Qualify output format**. Every target cell must match, and an internal negative test must detect a 0.01 change.
4. Switch the top-right identity to **Demo approver**, then click **Approve configuration**.
5. Switch back to **Demo preparer**. Open **Run validation**, then click its **Run validation** action. The whitespace and resulting coverage mismatch must appear. Source location is line 2, account.
6. Click **Propose automatic corrections**. Open **Review corrections**, switch to **Demo approver**, inspect the before/after values, and choose **Approve and apply**.
7. Switch to **Demo preparer** and run validation again. All configured synthetic preparation controls should now pass. This is a computed result, not a seeded status.
8. Switch to **Demo approver**. In **Release files**, click **Approve and create release**. Download **Load CSV** and **Evidence ZIP**.
9. Download **Sample files** and unzip them. Switch to **Demo preparer**. In **Files & period**, choose evidence type **FCCS returned input cells** and upload `returned-match.csv`.
10. In **Verify FCCS results**, select your release and click **Verify loaded input**. It should PASS. Upload `returned-cent-error.csv` as the same evidence type and verify again. It must FAIL at exactly **0.01**. Earlier results and original files remain preserved.

These files have not been loaded into your Oracle tenant. The sample simulates returned evidence to demonstrate the checks. Do not use the example qualification reference for real data.

## Information to collect once per approved configuration version

**Application metadata:** application name, cube, every active dimension, exact member names, entity base currencies, standard input members and custom dimensions. The template starts with scenario, year, period, entity, account, currency, view, movement, data_source, consolidation, intercompany and an example product dimension. Currency, intercompany and other conditional choices must match your actual FCCS application's enabled features; unused conditional dimensions can be represented by the exact configured singleton input convention only if that matches your integration.

**Source interpretation:** CSV column names, member mappings, missing-column defaults, account sign conventions, source-system IDs and stable record IDs. Defaults apply only when a column is absent; an empty or invalid member is not silently replaced. Mappings are exact, case-sensitive transformations approved with the profile.

**Business controls:** whether trial balance and journal checks apply, expected IC account pairs, approved rate types by account, reporting currency and preview rounding. A disabled optional check requires an applicability reason. IC records block if the IC check is disabled. Record unsupported required controls so the release remains blocked.

**Integration contract:** the precise target headers, delimiter, column order and Merge/Replace behavior. The engine outputs one amount per identical complete dimension intersection. It retains contributing source rows in `validation.json`; record IDs are not dimensions in the load file. It does not execute Data Exchange mappings or load modes remotely. Accumulate behavior is intentionally unsupported because reloading a file could double values.

**Qualification:** an approved source extract and the target CSV accepted by your particular integration, plus a traceable Oracle job/reference. The target must contain complete, unique cells. For each custom rule, supply a positive example and a deliberately incorrect negative example using valid source records.

In **Application setup**, enter the metadata and mappings, edit headers, and **Save new version**. You can import/export the JSON profile or edit advanced fields in the JSON editor. Save after making changes. The server rejects incomplete or contradictory profiles. Qualify the saved version, qualify its rules, and have a different person approve it. Any subsequent profile edit creates a new version needing new qualification and approval.

## Files required each period

Use UTF-8 CSV. Financial amounts and rates are plain decimal strings, such as `1234.56`, `-25.01`, `0`, or `1.23456789`. Maximum input precision is 38 total digits and 18 fractional digits. Do not use scientific notation, thousands separators, currency symbols, Excel formulas or binary spreadsheet files. This release does not ingest XLSX, XML, PDFs or ZIP input packages.

### Source GL / trial balance

Required columns are `source_id`, `record_id`, `amount`, all configured dimensions not supplied by approved defaults, and `journal_id` when journal checks are enabled. Use one unique `source_id` / `record_id` pair for every original record across all source files. Negative amounts represent credits under the sample convention. Configure actual sign rules explicitly.

`samples/file-workbench/source.csv` is the complete working header/row example. You may upload several source CSVs. Different file names combine into the period; uploading the same filename replaces its active version and preserves the earlier original. Deactivate files from old scopes before validating a new period. Sources must be at base-entity currency. The engine does not guess transaction-to-base conversions.

### Independent source control totals

Upload one CSV with these exact headers:

```csv
source_id,entity,currency,row_count,total,absolute_total
ERP_US01,US01,USD,4,0.00,2250.00
ERP_US02,US02,USD,4,0.00,1850.00
```

Each row represents one expected source/entity/currency group. Entity/currency are canonical mapped members. Totals use original source amounts before sign transformations. `total` is their signed sum; `absolute_total` is the sum of their absolute values. `row_count` counts original records, not aggregated output cells. The manifest must contain every expected group, and each scoped entity must have source records. Zero-row groups are not supported in this release.

Obtain these counts/totals independently from the source system or approved control report. Computing them from the same incomplete upload does not establish completeness. Offset pairs can disappear without changing a signed total; counts and absolute totals help detect that. The tool still depends on truthful, complete independent scope information.

### Period exchange rates

If FX checking is enabled, upload exactly one CSV:

```csv
scenario,year,period,from_currency,to_currency,rate_type,rate
Actual,FY26,Nov,USD,USD,Average,1
Actual,FY26,Nov,EUR,USD,Average,1.08375
```

Rates must be positive and have unique keys. All rows must match the selected scenario/year/period and configured currencies. Each non-reporting input currency requires its configured account rate type to the reporting currency. Reporting currency itself uses identity conversion. The preview multiplies per source record and rounds using the approved scale and mode. It never overwrites original input amounts, and it is not a reproduction of FCCS aggregate rounding, historical overrides, CTA or translation rules. Rates CSV is evidence for this tool, not an Oracle rate-load format.

### Qualification evidence

Upload **Qualification: approved source** using the source layout and **Qualification: accepted target** using the exact output layout. These are separate evidence types from the current period source. Qualification checks mappings and output cells; it does not contact Oracle or verify that your reference actually identifies a successful load. Independent approval must confirm the reference and application settings.

### Returned files

Use the exact export headers and delimiter from the release's profile, complete dimension values, one row per cell, and precise amounts. Extract the same scenario, year, period, entities, input/parent level, movement, view, data source, consolidation, currency, intercompany and custom dimensions. Do not compare a periodic input file to a YTD parent consolidation file.

- **FCCS returned input cells:** compares directly with the approved released CSV.
- **Expected consolidated results:** independently calculated expected cells for the intended post-consolidation scope. A different approver must approve this file with a reference.
- **FCCS consolidated results:** compares to that approved expected file. Include all expected zero cells explicitly if they are part of the contract. A missing zero cell is not automatically assumed to be zero.

This release compares consolidated cells but does not independently calculate all FCCS consolidation behavior. Profiles must include the returned parent/dimension members if you intend to verify them. Obtain the expected result from an independently approved model or prior qualified control process, not by copying the returned actual.

## Custom rules

Custom rules are optional. The home page now provides the [automatic upload and validation workflow](AUTOMATIC_VALIDATION_GUIDE.md), which requires no rule-building step. For additional controls, open **Optional custom rules**. A rule can require selected amounts to sum to zero, equal a precise amount, or include a specific member. Enter an ID/name, member filters as JSON, and grouping dimensions. Currency, scenario, year and period grouping is mandatory. Include entity and other dimensions appropriate to your control; avoid unintended netting.

For example, a sum-zero rule filtering `{"account":["Cash","Equity"]}` and grouping `entity,currency,scenario,year,period` checks those accounts separately by entity. A required-member rule can require `Cash` within each group. Empty required selections block (or fail a required-member check); they do not automatically pass.

Add the rule to your draft and save the configuration version. Select the saved rule under **Qualify a saved custom rule**. Upload one passing and one failing source CSV. Both must have valid metadata and decimals. A missing-data error is not accepted as proof of financial error detection. After qualification, the independent configuration approver reviews the examples and profile.

Arbitrary scripts, ownership formulas, complex rollforwards and custom FCCS calculation-rule interpreters are not implemented. Add a required unsupported control to prevent a false release, or implement and qualify the required control in code before using that scope.

## Correcting errors

Validation identifies the file, physical CSV line, field and exact amounts where available. For an unknown member, update the source or propose a mapping in a new configuration version. For a wrong rate, upload the approved replacement rate file. For a missing record, obtain the complete source extract and correct independent coverage. Do not insert a plug to force a trial balance or IC match.

The automatic proposal feature only trims leading/trailing whitespace. It shows before and after values and requires approval; no source is silently rewritten. A manual correction needs the source file, physical line, column, corrected value and a meaningful evidence reference. A separate approver applies it. All changes preserve the original, record the approving actor, create a new file hash, and require another full validation. If financial corrections change original source totals, obtain correspondingly corrected independent source controls; the app will not alter the manifest automatically.

## Release and Oracle processing

An approver can release only after configuration approval, output/rule qualification, a current PASS run and no pending current correction. Reusing the same inputs returns the same release identity. A new source, rate, coverage, scope or profile invalidates readiness without altering a previously released package.

Only `fccs-load.csv` is intended for your qualified integration. Keep the ZIP evidence separately. `manifest.json` records the exact scope, version, engine, excluded controls, load behavior and SHA-256 hashes. The audit snapshot covers the preparation history at release construction; the live downloadable audit also includes the release event itself and later verification events.

In Oracle, use the qualified integration and load behavior. Inspect actual load/import status and rejection logs, then run the required translation, elimination, consolidation and your organization's remaining close checks. Export the relevant complete cells and verify them here. A successful preparation PASS cannot certify permissions, period locks, changed application metadata, Oracle jobs or financial logic not represented in the configured checks.

For each later period, save its scope, deactivate old source/reference files, upload the new independent evidence, validate, correct/approve, release, and compare the returned results. Keep audit history and database backups according to your organization's retention requirements.
