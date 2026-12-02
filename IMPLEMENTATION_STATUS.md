# File workbench implementation status

Release: file-workbench-1.1.0. Automatic workflow verification date: 2 December 2026 (Asia/Karachi). Unchanged legacy Python checks below were last run on 23 November 2026.

## Delivered

- Added **Automatic validation** as the home page: source upload and checking in one atomic action, file inspection before application setup, detected periods, exact entity/currency totals, optional custom rules, direct profile import, approved release downloads and upload-triggered returned-cell comparison.
- Added automatic revalidation after file/profile/scope changes and approved corrections. Unchanged inputs reuse their current run. Expected entities come from independent control totals; mixed periods cannot reuse a prior release-ready result. Source inspection never invents authoritative FCCS metadata.
- Changed deployed production startup to default to production when FCCS_MODE is absent. Synthetic demo mode is explicit; Windows local launchers retain their convenient demo startup. Added a dedicated operating guide for the automatic workflow.
- Replaced the in-memory simulated Node API and hardcoded successful pipeline with actual file-based computation. Unknown actions fail and old simulated endpoints return HTTP 410.
- Rebuilt the existing Next.js interface around setup, files/period, rules, validation, correction review, releases, returned verification, audit/history and an operating guide.
- Added configurable standard/custom dimensions, exact member validation, source columns, defaults, explicit mappings/signs, entity base currencies and a target CSV contract.
- Added exact base-10 financial arithmetic, strict decimal parsing, quoted CSV support and file/row limits. Browser CSV upload rejects invalid UTF-8 and preserves a UTF-8 BOM in original evidence.
- Added source coverage using independent counts, signed and absolute totals; duplicate IDs, period/entity scope, trial balance, journal balance, reciprocal common-currency intercompany matching, rate coverage and explicit FX multiplication previews.
- Added custom exact-sum and required-member rules with positive/negative example qualification. Unsupported required controls remain BLOCKED.
- Added immutable configuration versions, golden-source/accepted-target qualification, a negative cent test, independent approval, proposed whitespace/manual corrections, original file preservation and mandatory revalidation.
- Added a current-evidence release gate, immutable load/evidence packages, SHA-256 manifests, exact returned-input comparisons and consolidated comparisons to independently approved expectations.
- Added production signed sessions, salted scrypt password hashes, role checks, separate approvers, CSRF/origin checks, secure cookies, password-change session invalidation and process-local login throttling.
- Added PostgreSQL transaction/row locking, revision conflict handling, durable file evidence and append-only audit rows. Local atomic file storage is restricted to demo mode.
- Retained the GitHub monorepo layout; `apps/web` is self-contained for Hostinger Node 24. Added Windows launchers, environment templates, account setup, samples and detailed guides. No Oracle network connector is part of this application.

## Verification

- 53 Node financial/workflow regression tests passed, including upload-first checking, exact cents beyond JavaScript safe-integer range, ambiguous headers, blank IDs, JPY/KWD rounding, duplicate/missing scope, independent coverage, intercompany mismatches, absent rates, immutable releases, concurrent saves, automatic correction rechecks, mixed-period blocking, roles, session tampering and custom-rule qualification.
- The 20 workflow tests also passed against a real PostgreSQL 18.6 database. The run persisted 95 audit events and the database rejected DELETE against the audit table.
- TypeScript checking and the optimized Next.js 15.5.29 production build passed on Node.js 24.22.0.
- All 8 browser/HTTP tests passed: upload-first checking and profile import, automatic correction/release/cent rejection, existing full workflow, custom-rule builder and evidence, UTF-8/BOM preservation, CSRF/origin rejection, mobile navigation and workspace isolation. They use the actual built Node API, not mocked successful results. Reports are in `reports/studio-*` and `reports/automatic-*`.
- npm dependency audit: zero known vulnerabilities (`reports/studio-npm-audit.json`). Patched Next.js and matching SWC; pinned patched PostCSS and sharp overrides.
- Retained Python regression suite: 87 passed. Bandit passed. Python dependency audit found no known vulnerabilities using Windows' trusted certificate store. TLS certificate verification remained enabled.
- Git whitespace validation and PowerShell launcher syntax checks passed.

## GitHub and Hostinger preparation

- The working repository, dependencies, samples and release archives are on E:. Removed the obsolete C: workspace and its compatibility links; future work should open `E:\FCCS\Workspace\outputs\fccs-validation`.
- Windows launchers now keep npm caches and temporary files in the ignored project `runtime/` directory. Each launcher sets its local request origin to the printed loopback URL unless explicitly configured. The full browser workflow passed through the background launcher.
- Hostinger instructions include the existing repository and site, `apps/web` root, Node 24, automatic deployment, the exact demo/production origin, account generation, PostgreSQL setup and persistence checks. A Hostinger MariaDB/MySQL database cannot substitute for PostgreSQL in this build.
- GitHub Actions uses verified v6 action commit IDs and read-only repository permissions. Its browser server has an explicit matching origin. Linux-hosted GitHub checks run after the user pushes; local verification was performed on Windows.
- Environment-file variants, private keys, local evidence, dependency folders and caches are excluded from Git and the source ZIP. The release archive's contents are verified against its SHA-256 manifest.
- This update prepares a local Git commit and source ZIP. On 2 December, the live health endpoint served the previous 1.0.0 workbench in demo/local-demo mode, and the PC's active GitHub account had pull access but no push permission. The user reports PostgreSQL and production accounts are configured; their activation in the live deployment remains to be verified.

## Boundaries and dependencies

There is no universal guarantee of successful FCCS loading or financial correctness. The release attests that configured checks passed for the exact supplied evidence. Independently sourced metadata, control totals, rules and accepted integration evidence remain necessary. Production users must qualify this version with their own Oracle application and business cases.

The engine does not run or emulate complete Oracle translation, historical rates, CTA, multi-currency eliminations, ownership changes, parent consolidation, valid-intersection rules, period security, custom Groovy/calculation rules or Data Exchange jobs. You run those in Oracle and provide complete returned cells plus an independent expected result. It does not fabricate balancing entries, rates, partners or amounts to obtain PASS.

The current file interface accepts UTF-8 CSV and a JSON profile. It does not ingest XLSX/PDF/XML or arbitrary ZIP input packages. It has no scheduler, SSO/MFA, entity-level access segregation, notification delivery, object-store retention lock or universal business-rule interpreter. The older Python system has separate capabilities and is not silently integrated with this interface.

Production requires an HTTPS public origin, durable PostgreSQL, private session secret and at least two configured identities with preparation/approval roles. All authorized users share an organization workspace. Demo identity switching is for synthetic data; local demo disk and browser session identity are not a durable audit archive.

Limits: 2 MB per CSV, 10,000 total source rows per validation, 40 MB per workspace, 150 evidence versions, 100 validation runs, 50 profile versions, 100 custom rules, 2,000 audit events. Archive and back up completed workspaces before selecting a new workspace ID. Large enterprise datasets need a dedicated batch-processing/storage extension.

Deployment of 1.1.0 to the user's GitHub/Hostinger environment and live Oracle acceptance have **not** been performed. Publishing requires repository write access and the existing production settings applied to this deployment. Use `HOSTINGER_GUIDE.md` and confirm the deployed commit, production health, authenticated access and persistence before using real financial data.
