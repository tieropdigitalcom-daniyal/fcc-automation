# Deploy this build to your existing Hostinger site

Your supplied site is `https://modular-lawngreen-bison-68.hostingersite.com/`. The source repository is [tieropdigitalcom-daniyal/fcc-automation](https://github.com/tieropdigitalcom-daniyal/fcc-automation), on branch `main`. This delivery prepares a local commit; it does not push or redeploy the website. Hostinger instructions were checked against its official documentation on 23 November 2026.

On this computer, use `E:\FCCS\Workspace\outputs\fccs-validation`. Open this folder in your editor and terminal. The old C: compatibility links have been removed. The source ZIP is `E:\FCCS\Workspace\outputs\FCCS_Validation_App.zip`; GitHub deployment uses the repository, not that ZIP.

This is one Next.js application with its own Node API. Docker and a separate Python server are not required. A synthetic demo runs without a database. Real financial data requires PostgreSQL, HTTPS, a session secret and separate user accounts, as described below.

## 1. Confirm the application root

1. Sign in to Hostinger and open **Websites**.
2. Open the dashboard for `modular-lawngreen-bison-68.hostingersite.com`.
3. Open **Deployments** and **Redeploy**, or the dashboard's **Redeploy** action, to review build settings for the existing Node.js app.
4. Check the connected GitHub source is `tieropdigitalcom-daniyal/fcc-automation`, branch `main`. If GitHub is disconnected, use the dashboard's menu to **Connect to GitHub** and authorize access to this repository.
5. Set the following build values and save them. Use the Next.js preset's entry point if Hostinger manages it automatically.

- Framework: **Next.js**.
- Root directory: **apps/web**.
- Node.js version: **24.x**.
- Package manager: **npm**, using the committed `apps/web/package-lock.json`.
- Install command, if shown: **npm ci**.
- Build command: **npm run build**.
- Build output, if shown for Next.js: **.next**.
- Start command, if shown: **npm start**.

Use the Next.js server preset, not static HTML hosting. The app listens on Hostinger's `PORT` and `0.0.0.0`; do not hardcode a custom hosting port. No separate Python service is required. Hostinger documents root-directory selection for monorepos and Node 24 support: [monorepo settings](https://www.hostinger.com/support/how-to-deploy-monorepos-with-npm-yarn-or-pnpm-on-hostinger/), [Node web app setup](https://www.hostinger.com/support/how-to-deploy-a-nodejs-website-in-hostinger/).

## 2. Push the prepared commit and deploy the production app

Your real application uses the production environment in section 3 below. If PostgreSQL and user accounts are already configured, keep those private values and check that this deployment uses them. In particular, replace `FCCS_MODE=demo` with `FCCS_MODE=production`, then choose **Apply changes** and redeploy:

```text
FCCS_MODE=production
FCCS_PUBLIC_ORIGIN=https://modular-lawngreen-bison-68.hostingersite.com
NEXT_TELEMETRY_DISABLED=1
```

The database URL, session secret, workspace ID and production user JSON in section 3 must also be present. Remove the obsolete `API_ORIGIN` entry; this build no longer forwards API requests to Python. Old simulated endpoints intentionally return 410. A production Next.js server now defaults to production mode when `FCCS_MODE` is absent; demo mode requires an explicit `FCCS_MODE=demo`. Do not use demo mode for real finance uploads.

`FCCS_PUBLIC_ORIGIN` must be the address users actually open, with no path or trailing slash. If you later connect a custom domain, change this value to its HTTPS origin as well. This applies to demo uploads too because Hostinger serves the app behind a proxy.

Enable automatic deployment for branch `main` if you want pushes to update this existing website. Then open PowerShell and run:

```powershell
Set-Location 'E:\FCCS\Workspace\outputs\fccs-validation'
git status --short --branch
git log --oneline origin/main..HEAD
git push origin main
```

The prepared checkout already has its release commit. `git status` should show a clean working tree and the branch ahead of `origin/main`; `git log` identifies the commit being published. If GitHub asks you to sign in, complete Git Credential Manager's browser sign-in. This checkout uses Windows' trusted certificate store for Git HTTPS. If another Windows checkout reports a certificate error, use `git -c http.sslBackend=schannel push origin main`; keep certificate verification enabled.

If automatic deployment is off, choose **Redeploy** after the push. Check both the commit's GitHub **Actions** result and Hostinger's **Deployments** result. If your organization requires CI to pass before publication, keep automatic deployment off and manually redeploy after the checks succeed. Do not force-push if another person has changed `main`; fetch and review those changes first.

The ZIP is a separate source delivery copy and has no Git history. Do not replace the `.git` folder or initialize a second repository. Local `.env` variants, private keys, `.fccs-data`, runtime evidence, caches, dependencies and `.next` are excluded from the prepared release. Sample CSVs and synthetic evidence are included intentionally.

Wait for Hostinger's deployment to succeed. Open [the health endpoint](https://modular-lawngreen-bison-68.hostingersite.com/api/studio/health); it should report `status: ok`, engine `file-workbench-1.1.0`, mode `production` and storage `postgresql`. An anonymous browser must see a sign-in screen. After sign-in the home page must say **Automatic validation**, with no demo identity selector. Use [AUTOMATIC_VALIDATION_GUIDE.md](AUTOMATIC_VALIDATION_GUIDE.md) for the upload-to-return workflow. If old content remains, verify the deployed commit and root directory, then hard-refresh the browser. Auto-deployment troubleshooting is covered in [Hostinger's GitHub connection instructions](https://www.hostinger.com/support/how-to-deploy-a-nodejs-website-in-hostinger/).

## 3. Enable durable production storage

Provision a PostgreSQL database accessible from the Hostinger app. This build was tested with PostgreSQL 18.6. Hostinger's ordinary Web/Cloud database is MariaDB/MySQL and cannot be used with this application's PostgreSQL driver. Choose an approved external PostgreSQL service or PostgreSQL on a VPS; no Docker installation on your PC is needed. Hostinger documents these options under [supported databases](https://www.hostinger.com/support/which-databases-and-data-tools-are-supported-at-hostinger/).

Use the database provider's hostname, database, user, password, network allow-list and CA instructions. Follow your organization's data-location requirements. Never paste database credentials into GitHub or a chat. Obtain a PostgreSQL connection URL; this application does not use a database vendor's public frontend API key.

Set these **private server environment variables** in Hostinger:

```text
FCCS_MODE=production
FCCS_PUBLIC_ORIGIN=https://modular-lawngreen-bison-68.hostingersite.com
FCCS_DATABASE_URL=postgresql://YOUR_USER:YOUR_URL_ENCODED_PASSWORD@YOUR_DB_HOST:5432/YOUR_DATABASE
FCCS_SESSION_SECRET=YOUR_GENERATED_RANDOM_SECRET
FCCS_WORKSPACE_ID=finance-close
FCCS_USERS_JSON=YOUR_GENERATED_USERS_JSON
NEXT_TELEMETRY_DISABLED=1
```

Do not prefix secrets with `NEXT_PUBLIC_`. URL-encode special characters in the database password. TLS certificate verification is enabled. If your provider uses a private CA, set `FCCS_DB_CA` to its PEM certificate, with literal `\n` for line breaks if necessary. Do not disable certificate validation to make an untrusted connection work. `FCCS_DB_SSL=disable` exists only for trusted local test databases.

Paste values in Hostinger without adding surrounding quotes. Keep the user JSON on one line, with the JSON's own double quotes intact. After saving all production values, restart or redeploy the app and sign in with the configured accounts. Hostinger explains runtime refresh and build-time settings in [its environment-variable guide](https://www.hostinger.com/support/how-to-edit-or-add-environment-variables-after-deployment/).

Database initialization is idempotent and runs on the first workspace request. The database account initially needs permission to create tables, a trigger and a trigger function in the selected schema. You do not need a Hostinger SSH npm command to initialize it. Alternatively, run `npm run db:migrate` locally from `apps/web` after supplying the same environment. The CLI reads environment variables; for a local `.env.local` use `node --env-file=.env.local --experimental-strip-types scripts/migrate.ts`.

Verify storage by signing in, saving an application profile, signing out, then signing back in and checking that it remains. Repeat after a controlled redeploy before uploading real data. `/api/studio/health` reports the configured storage type; it does not test database connectivity or durability.

Back up `fccs_file_workspaces` and `fccs_file_audit` together. Test a database restore before real close use. Financial CSV contents are held privately in PostgreSQL, not in the public website directory. The database and hosting administrators remain privileged; hash chains are tamper-evident records, not protection against every privileged administrator action.

## 4. Create separate preparer and approver accounts

On Windows, run from the repository root:

```powershell
.\scripts\create-workbench-users.ps1
```

The script prompts for two user IDs, names and passwords. Password input is hidden. Copy its one-line JSON into Hostinger's `FCCS_USERS_JSON`. It contains salted scrypt hashes, not plaintext passwords. Keep the JSON private.

Create a session secret locally:

```powershell
node -e "console.log(require('node:crypto').randomBytes(48).toString('hex'))"
```

Copy the result into `FCCS_SESSION_SECRET`; do not commit it. The same secret must persist across redeploys. Changing it revokes all existing sessions. Changing a user's stored password hash invalidates that user's sessions. Sessions otherwise last eight hours. Logout clears the browser cookie.

Roles are `preparer`, `approver`, `admin`, and `viewer`. Even an administrator cannot approve their own configuration or correction. Use two real people for independent approval. Demo role switching is unavailable in production. All accounts can view the organization's financial evidence; this is not an entity-segregated multi-client deployment. Login has process-local attempt throttling; use hosting access controls as appropriate for your organization. Enterprise SSO/MFA is not implemented in this release.

## 5. Configure real application information

Production starts with an empty workspace. Create your real profile; do not simply approve the synthetic profile. Supply the exact dimensions, member lists, source mapping, sign conventions, entity currencies and Data Exchange layout. Upload a historically accepted source/target pair and reference the actual Oracle integration and job when qualifying the profile.

Have a different approver review the configuration and its qualification evidence. Follow the full source-to-returned-result workflow. The application cannot promise that unknown or unmodeled FCCS rules will pass.

## 6. Limits and troubleshooting

- **Unexpected end of JSON input:** the response-handling fix reports the failed endpoint and HTTP status for empty, interrupted or non-JSON server responses. A successful login followed by a database failure now opens workspace recovery instead of returning to the password form. The underlying connection/proxy failure still requires the runtime log for that endpoint.
- **Supabase direct endpoint and network failure:** if the Hostinger server cannot reach the direct IPv6 database endpoint, copy the Session pooler connection string from Supabase's Connect dialog into FCCS_DATABASE_URL. Copy its full host, port and username; the pooled username differs from the direct username. This is a network compatibility option, not proof of the cause of an empty response. See [Supabase connection guidance](https://supabase.com/docs/guides/database/connecting-to-postgres).
- **Demo label together with Workspace unavailable:** the earlier interface defaulted to a demo label when the workspace request failed. The session-recovery fix removes that fallback and provides Retry connection. Check the health endpoint for the actual server mode. A production health response does not prove database connectivity.
- **Security token is invalid:** the updated client refreshes the session without replaying the failed action. Review the refreshed workspace and retry. After a deployment or secret change, reopen the site and sign in again. Keep one stable FCCS_SESSION_SECRET across server instances and restarts.
- **Database-specific connection error:** the updated server reports recognized network, authentication, permission and TLS error codes without printing credentials. Correct the indicated database setting; do not disable TLS verification. Runtime logs include only the error name and recognized code.
- **Build cannot find package.json:** set root directory to `apps/web`.
- **Python / Redis connection refused:** remove old API routing; the current build uses its own Node routes.
- **Sign-in page fails:** check private environment keys, exact HTTPS public origin, 32+ character secret and valid user JSON. At least two accounts with preparation and approval capabilities are required.
- **Origin not allowed:** `FCCS_PUBLIC_ORIGIN` must exactly match the origin in the browser, with no path and no trailing slash. Choose one canonical domain.
- **Database unavailable:** check database host reachability, credentials, URL encoding, TLS CA and schema permissions. `/health` is a liveness check, not proof of database readiness.
- **Workspace changed:** another tab saved evidence. Refresh and retry against the new revision; do not overwrite concurrent changes.
- **Correction is stale:** the source was replaced after proposal. Validate the current file and propose a new change.
- **File rejected:** use UTF-8 CSV, at most 2 MB/file and 10,000 total source rows per validation. Use plain decimals without commas or exponent notation.
- **Retention limit:** maximum 40 MB/workspace, 150 evidence versions, 100 runs and 2,000 events. Export your audit/release evidence and back up the database before an administrator selects a new `FCCS_WORKSPACE_ID`. Re-enter the saved profile and requalify/approve in the new workspace. Old workspaces remain in the database.
- **Redeploy lost demo state:** production requires PostgreSQL; demo disk is not a durable close archive. Browser demo workspace identity also expires with its session.

Processing is synchronous and bounded; this release has no background scheduler. Hostinger managed Node hosting does not run Python/Redis side services or persistent queue workers. See [Hostinger runtime limits](https://www.hostinger.com/support/hostinger-node-js-limits-for-web-and-cloud-plans/). Larger datasets need a separately engineered batch-processing/storage architecture.

For rollback, deploy your previously reviewed Git commit through Hostinger and retain a database backup. Do not deploy the old simulated API for real financial work. This new application uses separate PostgreSQL table names and does not migrate or overwrite the legacy Python database.

## 7. Future updates from E:

Open the repository on E:, make your changes, then run:

```powershell
. .\scripts\use-project-cache.ps1
Set-Location apps/web
npm test
npm run typecheck
npm run build
Set-Location ../..
git diff --check
git status --short
git add --all
git diff --cached --stat
git commit -m "Describe this FCCS update"
git push origin main
```

Review the staged file list before committing. The launcher cache helper keeps npm and temporary files in the ignored `runtime/` folder on E:. Release archives can be regenerated with the optional Python packaging helper, but they are not needed for GitHub-to-Hostinger deployment. Keep your current repository instead of copying the whole project back to C:.
