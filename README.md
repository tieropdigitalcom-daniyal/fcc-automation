# FCCS File Validation Workbench

Prepare, validate, independently approve, and release files for your own FCCS Data Exchange integration. Upload returned FCCS cells to verify the result. This application has **no Oracle connection** and does not request Oracle credentials.

Start on **Automatic validation**: upload files for immediate checks, review exact period/entity/currency totals, resolve findings, download an approved load file and compare an uploaded Oracle return automatically. Custom rules are optional. See [the automatic workflow guide](AUTOMATIC_VALIDATION_GUIDE.md).

The current application is entirely inside `apps/web`: Next.js, TypeScript, an exact BigInt decimal engine, and PostgreSQL in production. **No Docker, Python, Redis or separate API server is needed.** The older Python implementation remains in the repository for reference and independent use; it is not the backend of this interface. Its historical documentation is in `LEGACY_BACKEND.md`.

## Run it yourself

Install Node.js **24.x**, open a terminal in this repository, and run:

```powershell
cd apps/web
npm ci
npm run build
$env:FCCS_MODE = 'demo'
$env:FCCS_PUBLIC_ORIGIN = 'http://localhost:3000'
npm start
```

Open `http://localhost:3000`. The home page is **Automatic validation**. For a synthetic walkthrough, open **Close overview**, choose **Load synthetic example**, then follow **How to use** in the application. Stop the server with Ctrl+C. Node's development mode is also available with `npm run dev`.

On Windows you can instead double-click **Start File Workbench.cmd**. This installs dependencies, builds, and starts on loopback. Keep its terminal open. Existing `scripts/start-local.ps1` / `scripts/stop-local.ps1` provide a background start/stop pair using only Node.

The Windows launchers keep npm's cache and temporary build files inside the ignored `runtime/` directory on the project's own drive. On this computer, the working repository is `E:\FCCS\Workspace\outputs\fccs-validation`; open that folder for future Git operations. To keep manual terminal commands on the same drive too, run `. .\scripts\use-project-cache.ps1` from the repository root before running npm. These settings do not change Windows-wide environment variables.

A deployed production server defaults to **production** if `FCCS_MODE` is unset. Set `FCCS_MODE=demo` explicitly for synthetic testing; the Windows local launchers do this when no mode is supplied. Demo users can switch between preparer and approver; production disables this and requires separate configured accounts and PostgreSQL. Demo files can disappear on a hosting redeploy. Demo sessions expire after eight hours and an unconfigured session secret changes on server restart.

## Guides and samples

- **`AUTOMATIC_VALIDATION_GUIDE.md`**: upload-first workflow, automatic rechecks, exact findings, approved releases, return comparison and assurance limits.
- **`HOSTINGER_GUIDE.md`**: exact GitHub deployment settings, production environment, accounts, database, troubleshooting and rollback.
- **`FILE_WORKBENCH_GUIDE.md`**: required application information, every CSV layout, step-by-step sample run, mappings, rules, corrections, qualification and Oracle result verification.
- **`samples/file-workbench/`**: synthetic source, deliberate error, coverage, rates, profile, accepted-layout example, and returned one-cent mismatch. A ZIP is included and is also downloadable from every application page.
- **`IMPLEMENTATION_STATUS.md`**: implemented capabilities, limits and evidence from verification.

## What is implemented

Versioned profiles hold standard/custom dimensions, allowed members, source headers, defaults, explicit mappings, account signs, base currencies, FX requirements, reciprocal IC accounts, custom rules and output layout. Unknown members and missing evidence never become automatic PASS results.

Validation checks stable record IDs, independent counts/signed/absolute totals, period/entity scope, exact trial balance, journal balance, reciprocal IC balances, rate coverage and configured custom controls. Supported custom rules are exact sum-zero, sum-equals and required-member checks. Each custom rule needs passing and failing example evidence before approval.

Whitespace fixes and documented manual changes are proposals. A different approver must apply them. The original remains available and the result is a new evidence version. Revalidation is mandatory. Release requires an independently approved, qualified profile and all current mandatory checks passing. Output CSV aggregates only identical full-dimensional cells; individual record lineage stays in the report.

The ZIP contains the load CSV, original evidence, profile, exact findings, applied/proposed corrections, audit snapshot and hash manifest. A separate return-file comparison detects missing/extra/duplicate cells and exact amount differences. Consolidated comparisons require independently approved expected results.

## Assurance boundary

**A PASS proves the configured checks passed for the saved evidence. It is not a guarantee that every possible Oracle calculation or load will succeed.** FCCS security, period locks, valid intersections, actual metadata, custom calculation rules, historical rates, ownership and integration settings must match the qualified configuration. FX multiplication previews and reciprocal IC checks do not reproduce Oracle translation, CTA, elimination or consolidation. Unsupported required controls block release.

The application cannot infer completeness beyond your independently supplied coverage, or certify the correctness of an expectation you supplied. Obtain actual FCCS load and calculation results and return the complete cells for verification. The synthetic golden target is not evidence of acceptance by your Oracle tenant.

## Repository structure

```text
apps/web/app/                 UI and authenticated Node API
apps/web/lib/studio/          decimal engine, schemas, controls, workflow, storage, auth
apps/web/tests/               financial and workflow regression tests
apps/web/e2e-studio/          browser and HTTP security regressions
apps/web/scripts/            migrations, password hashing, sample generation
samples/file-workbench/      synthetic fixtures
scripts/                    Windows launchers and optional PostgreSQL test harness
packages/, services/        retained legacy Python implementation
```

## Verify a change

```powershell
cd apps/web
npm ci
npm test
npm run typecheck
npm run build
npm audit --audit-level=moderate
```

Run the built app on port 3100 for browser tests, setting `FCCS_MODE=demo` and `FCCS_PUBLIC_ORIGIN=http://127.0.0.1:3100` in the server's environment before `npm start -- --hostname 127.0.0.1 --port 3100`. In another terminal run `npm run test:e2e`. Windows tests use Edge; on Linux install Playwright Chromium and set `E2E_BROWSER=chromium`. If you choose another port, set both the server's `FCCS_PUBLIC_ORIGIN` and the test terminal's `E2E_BASE_URL` to that same address. All browser tests use synthetic evidence and isolated demo workspaces.

For a PostgreSQL-backed workflow test, set `FCCS_TEST_DATABASE_URL` to an isolated test database and run `npm test`. The optional Windows helper `python scripts/studio_postgres_check.py` provisions a temporary database if `embedded-postgres` and `psycopg` are installed. Python is only a test harness here, not an application dependency.

Production storage uses transactions, revision conflict detection, and append-only audit rows. All authorized accounts share one organization workspace. This release does not implement entity-level access segregation, SSO/MFA, scheduled jobs or an external immutable object store. Use separate deployments/databases for mutually restricted clients and do not represent this release as providing those controls.
