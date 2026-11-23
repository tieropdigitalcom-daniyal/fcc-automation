# File workbench implementation status

Release: file-workbench-1.0.0. Verification date: 23 November 2026 (Asia/Karachi).

## Delivered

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

- 42 Node financial/workflow regression tests passed, including exact cents beyond JavaScript safe-integer range, JPY/KWD rounding, duplicate/missing scope, independent coverage, intercompany mismatches, absent rates, immutable releases, concurrent saves, stale corrections, roles, session tampering and custom-rule qualification.
- The 14 workflow tests also passed against a real PostgreSQL 18.6 database. The run persisted 73 audit events and the database rejected DELETE against the audit table.
- TypeScript checking and the optimized Next.js 15.5.29 production build passed on Node.js 24.22.0.
- All 6 browser/HTTP tests passed: full correction/release/cent-rejection flow, custom-rule builder and evidence, UTF-8/BOM preservation, CSRF/origin rejection, mobile navigation and workspace isolation. They use the actual built Node API, not mocked successful results. The final Playwright report and screenshots are in `reports/studio-*`.
- npm dependency audit: zero known vulnerabilities (`reports/studio-npm-audit.json`). Patched Next.js and matching SWC; pinned patched PostCSS and sharp overrides.
- Retained Python regression suite: 87 passed. Bandit passed. Python dependency audit found no known vulnerabilities using Windows' trusted certificate store. TLS certificate verification remained enabled.
- Git whitespace validation and PowerShell launcher syntax checks passed.

## GitHub and Hostinger preparation

- The working repository, dependencies, samples and release archives are on E:. Removed the obsolete C: workspace and its compatibility links; future work should open `E:\FCCS\Workspace\outputs\fccs-validation`.
- Windows launchers now keep npm caches and temporary files in the ignored project `runtime/` directory. Each launcher sets its local request origin to the printed loopback URL unless explicitly configured. The full browser workflow passed through the background launcher.
- Hostinger instructions include the existing repository and site, `apps/web` root, Node 24, automatic deployment, the exact demo/production origin, account generation, PostgreSQL setup and persistence checks. A Hostinger MariaDB/MySQL database cannot substitute for PostgreSQL in this build.
- GitHub Actions uses verified v6 action commit IDs and read-only repository permissions. Its browser server has an explicit matching origin. Linux-hosted GitHub checks run after the user pushes; local verification was performed on Windows.
- Environment-file variants, private keys, local evidence, dependency folders and caches are excluded from Git and the source ZIP. The release archive's contents are verified against its SHA-256 manifest.
- This delivery prepares a local Git commit and source ZIP. It does not push to GitHub or change the live Hostinger deployment.

## Boundaries and dependencies

There is no universal guarantee of successful FCCS loading or financial correctness. The release attests that configured checks passed for the exact supplied evidence. Independently sourced metadata, control totals, rules and accepted integration evidence remain necessary. Production users must qualify this version with their own Oracle application and business cases.

The engine does not run or emulate complete Oracle translation, historical rates, CTA, multi-currency eliminations, ownership changes, parent consolidation, valid-intersection rules, period security, custom Groovy/calculation rules or Data Exchange jobs. You run those in Oracle and provide complete returned cells plus an independent expected result. It does not fabricate balancing entries, rates, partners or amounts to obtain PASS.

The current file interface accepts UTF-8 CSV and a JSON profile. It does not ingest XLSX/PDF/XML or arbitrary ZIP input packages. It has no scheduler, SSO/MFA, entity-level access segregation, notification delivery, object-store retention lock or universal business-rule interpreter. The older Python system has separate capabilities and is not silently integrated with this interface.

Production requires an HTTPS public origin, durable PostgreSQL, private session secret and at least two configured identities with preparation/approval roles. All authorized users share an organization workspace. Demo identity switching is for synthetic data; local demo disk and browser session identity are not a durable audit archive.

Limits: 2 MB per CSV, 10,000 total source rows per validation, 40 MB per workspace, 150 evidence versions, 100 validation runs, 50 profile versions, 100 custom rules, 2,000 audit events. Archive and back up completed workspaces before selecting a new workspace ID. Large enterprise datasets need a dedicated batch-processing/storage extension.

Deployment to the user's GitHub/Hostinger environment and live Oracle acceptance have **not** been performed. User-controlled push/deploy remains the next step. Use `HOSTINGER_GUIDE.md` and confirm the deployed commit and `/api/studio/health` before using the site.
