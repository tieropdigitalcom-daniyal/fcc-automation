"use client";
import { useState } from "react";
import type { ChangeEvent, ReactNode } from "react";
import { Upload, FileCheck2, ArrowDownToLine } from "lucide-react";
import type { publicState } from "../lib/studio/service";
import type { Finding } from "../lib/studio/schema";

type Props = {
  state: ReturnType<typeof publicState>;
  busy: boolean;
  canPrepare: boolean;
  canApprove: boolean;
  perform: (
    action: string,
    payload?: Record<string, unknown>,
    message?: string,
  ) => Promise<boolean>;
  navigate: (
    page: "application" | "files" | "corrections" | "releases" | "verification",
  ) => void;
  findings: (items: Finding[]) => ReactNode;
  error: (message: string) => void;
};
async function readFile(file: File) {
  if (file.size > 2 * 1024 * 1024)
    throw new Error("Each file must be at most 2 MB.");
  try {
    return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(
      await file.arrayBuffer(),
    );
  } catch {
    throw new Error("Export this file with valid UTF-8 encoding.");
  }
}
function Status({ value }: { value: string }) {
  return (
    <span
      className={
        "s-badge " +
        (value === "PASS" ? "good" : value === "FAIL" ? "bad" : "neutral")
      }
    >
      {value}
    </span>
  );
}
function Panel({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="s-panel">
      <div className="s-panel-head">
        <h2>{title}</h2>
      </div>
      {children}
    </section>
  );
}
export default function AutomaticView({
  state,
  busy,
  canPrepare,
  canApprove,
  perform,
  navigate,
  findings,
  error,
}: Props) {
  const [kind, setKind] = useState("source"),
    [selectedRelease, setSelectedRelease] = useState("");
  const config = state.configs.find((c) => c.id === state.activeConfigId);
  const inspection = state.inspection;
  const run = state.runs.find((r) => r.id === state.automation?.runId);
  const currentRelease =
    run &&
    state.releases.find(
      (r) => r.inputHash === run.inputHash && r.configId === run.configId,
    );
  const releaseId =
    selectedRelease ||
    (state.releases.length === 1 ? state.releases[0].id : "");
  const verification = state.verifications
    .filter((v) => v.releaseId === releaseId && v.kind === "loaded")
    .at(-1);
  const currentVerification =
    currentRelease?.id === releaseId && !state.releaseGates.length
      ? verification
      : undefined;
  const pending = state.proposals.filter(
    (p) =>
      !p.approvedBy &&
      p.changes.some((c) =>
        state.files.some((f) => f.active && f.id === c.fileId),
      ),
  );
  async function upload(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files || []);
    event.target.value = "";
    if (!files.length) return;
    try {
      if (
        files.length > 20 ||
        files.reduce((n, f) => n + f.size, 0) > 3 * 1024 * 1024
      )
        throw new Error(
          "Upload at most 20 files and 3 MB per batch (2 MB per file).",
        );
      const payload = {
        files: await Promise.all(
          files.map(async (file) => ({
            kind,
            name: file.name,
            content: await readFile(file),
          })),
        ),
      };
      if (
        new TextEncoder().encode(JSON.stringify(payload)).length >
        4.5 * 1024 * 1024
      )
        throw new Error(
          "This batch is too large after encoding. Upload fewer files together.",
        );
      await perform(
        "automate",
        payload,
        "Files saved and checked automatically. Review the results below.",
      );
    } catch (e) {
      error((e as Error).message);
    }
  }
  async function importProfile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    try {
      const profile = JSON.parse((await readFile(file)).replace(/^\uFEFF/, ""));
      await perform(
        "save_config",
        { profile },
        "Application profile imported as a new version. Qualify and approve it once before releasing files.",
      );
    } catch (e) {
      error((e as Error).message);
    }
  }
  async function uploadReturn(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    try {
      await perform(
        "verify_upload",
        {
          releaseId,
          kind: "loaded",
          name: file.name,
          content: await readFile(file),
        },
        "FCCS return file compared against the selected release, cell by cell.",
      );
    } catch (e) {
      error((e as Error).message);
    }
  }
  return (
    <>
      <div className="s-auto-steps" aria-label="Validation stages">
        <div>
          <strong>File checks</strong>
          <Status value={inspection.status} />
          <small>
            {inspection.rowCount} rows · {inspection.files.length} active files
          </small>
        </div>
        <div>
          <strong>Application checks</strong>
          <Status value={state.automation?.status || "NOT RUN"} />
          <small>
            {config
              ? config.profile.application
              : "Application references needed"}
          </small>
        </div>
        <div>
          <strong>Load release</strong>
          <Status value={state.releaseGates.length ? "BLOCKED" : currentRelease ? "PASS" : "READY FOR REVIEW"} />
          <small>
            {currentRelease
              ? "Approved release available"
              : "Independent approval required"}
          </small>
        </div>
        <div>
          <strong>FCCS input comparison</strong>
          <Status value={currentVerification?.status || "NOT VERIFIED"} />
          <small>Upload the cells exported after loading</small>
        </div>
      </div>
      <Panel title="Upload your close files">
        <p>
          Upload CSVs and the app checks them immediately. You do not need to
          create rules. Original values are preserved; financial changes require
          review.
        </p>
        <div className="s-auto-upload">
          <label className="s-field">
            <span>File purpose</span>
            <select
              aria-label="Automatic file purpose"
              value={kind}
              disabled={busy}
              onChange={(e) => setKind(e.target.value)}
            >
              <option value="source">Source data</option>
              <option value="coverage">
                Independent source control totals
              </option>
              <option value="rates">Period exchange rates</option>
            </select>
          </label>
          <label
            className={"s-upload " + (busy || !canPrepare ? "disabled" : "")}
          >
            <Upload size={22} />
            <strong>Upload and validate</strong>
            <span>UTF-8 CSV · 2 MB per file · 10,000 active source rows</span>
            <input
              aria-label="Upload and validate CSV files"
              type="file"
              accept=".csv,text/csv"
              multiple={kind === "source"}
              disabled={busy || !canPrepare}
              onChange={upload}
            />
          </label>
        </div>
        <div className="s-actions">
          <button
            className="s-button"
            disabled={busy || !canPrepare || !inspection.files.length}
            onClick={() =>
              perform("automate", {}, "Automatic checks refreshed.")
            }
          >
            <FileCheck2 size={17} />
            Check current files
          </button>
          <button
            className="s-button secondary"
            disabled={busy}
            onClick={() => navigate("files")}
          >
            Manage active files
          </button>
          {inspection.files.length > 0 && (
            <a className="s-button secondary" href="/api/studio/inspection">
              <ArrowDownToLine size={17} />
              File inspection report
            </a>
          )}
        </div>
        <p className="s-muted">
          Use a different source filename to add a file. Uploading the same name
          replaces its active version and keeps the original in history. Keep
          one close period active when preparing a load release.
        </p>
        {state.automation && (
          <div className="s-callout" role="status">
            {state.automation.message}
          </div>
        )}
      </Panel>
      <Panel title="One-time FCCS reference setup">
        <p>
          {config
            ? `${config.profile.application}: ${Object.keys(config.profile.dimensions).length} dimensions loaded. `
            : "File checks work now. For application-specific checks, import the profile that describes your actual FCCS application. "}
          The app needs authoritative members, source mappings, entity
          currencies and the accepted Data Exchange layout. It cannot learn
          which members are valid from the data being checked.
        </p>
        <div className="s-actions">
          <label className="s-button secondary">
            Import application profile
            <input
              className="s-file-input"
              aria-label="Import application profile"
              type="file"
              accept=".json,application/json"
              disabled={busy || !canPrepare}
              onChange={importProfile}
            />
          </label>
          <button
            className="s-button secondary"
            disabled={busy}
            onClick={() => navigate("application")}
          >
            {config
              ? "Review application setup"
              : "Set up application references"}
          </button>
        </div>
        <small>
          Import the workbench profile JSON format. Raw Oracle metadata ZIPs are
          not accepted here. No Oracle password or connection is required.
        </small>
        <details className="s-auto-details">
          <summary>Built-in checks and required evidence</summary>
          <ul>
            <li>
              File structure, required values, exact decimals, whitespace and
              duplicate source identifiers run automatically.
            </li>
            <li>
              Member, scope, base currency and trial balance checks use the
              saved application profile.
            </li>
            <li>
              Completeness uses independently exported record counts, signed
              totals and absolute totals. Totals calculated from this upload are
              not independent proof.
            </li>
            <li>
              Journal checks need journal IDs; reciprocal intercompany checks
              need account pairs; rate coverage needs period rates and account
              rate types. Applicable controls are enabled in application setup.
            </li>
            <li>
              Custom rules are optional. Existing approved custom controls, if
              present, remain in force.
            </li>
            <li>
              Oracle permissions, locked periods, valid intersections,
              translation, eliminations and consolidation results remain
              unverified without their own Oracle evidence.
            </li>
          </ul>
        </details>
      </Panel>
      {inspection.files.length > 0 && (
        <Panel title="Detected periods and exact uploaded totals">
          <p>
            {inspection.periods.length} scenario/year/period combination(s)
            detected. Amounts below are before sign conversion, grouped by
            entity and currency. A zero total alone does not establish a valid
            trial balance.
          </p>
          <div className="s-table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Scenario / year / period</th>
                  <th>Entity / currency</th>
                  <th>Rows</th>
                  <th>Signed total</th>
                  <th>Absolute total</th>
                </tr>
              </thead>
              <tbody>
                {inspection.totals.slice(0, 100).map((t, i) => (
                  <tr key={i}>
                    <td>
                      {t.scenario} / {t.year} / {t.period}
                    </td>
                    <td>
                      {t.entity} / {t.currency}
                    </td>
                    <td>{t.rows}</td>
                    <td className="s-money">{t.signed}</td>
                    <td className="s-money">{t.absolute}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {inspection.totals.length > 100 && (
            <small>
              First 100 groups shown. The inspection report contains every
              group.
            </small>
          )}
          <details className="s-auto-details">
            <summary>Detected column mappings</summary>
            {inspection.files.map((file) => (
              <div key={file.id}>
                <h3>{file.name}</h3>
                <p>
                  {Object.entries(file.columns)
                    .map(([field, column]) => `${column} → ${field}`)
                    .join("; ")}
                </p>
                {file.otherColumns.length > 0 && (
                  <p>
                    Other columns (not validated as dimensions):{" "}
                    {file.otherColumns.join(", ")}
                  </p>
                )}
              </div>
            ))}
          </details>
        </Panel>
      )}
      <Panel title="Errors and missing evidence">
        <p>
          Findings identify the file, line, field and exact difference where
          available. Resolve the data error or supply the requested reference
          file, then the app checks again.
        </p>
        {findings([...inspection.findings, ...(run?.findings || [])])}
        {inspection.counts.FAIL +
          inspection.counts.BLOCKED +
          inspection.counts.PASS >
          inspection.findings.length && (
          <small>
            The screen shows the first 1,000 file findings. Download the full
            inspection report for every finding.
          </small>
        )}
        {run && (
          <div className="s-actions">
            <a
              className="s-button secondary"
              href={"/api/studio/run/" + run.id}
            >
              Application validation report
            </a>
            {!!run.corrections.length && !pending.length && (
              <button
                className="s-button"
                disabled={busy || !canPrepare}
                onClick={() =>
                  perform(
                    "propose_trim",
                    {},
                    "Corrections proposed. A different approver can review and apply them.",
                  )
                }
              >
                Propose safe corrections
              </button>
            )}
            {!!pending.length && (
              <button
                className="s-button"
                disabled={busy}
                onClick={() => navigate("corrections")}
              >
                Review pending corrections
              </button>
            )}
          </div>
        )}
      </Panel>
      <Panel title="Download for FCCS Data Exchange">
        {state.releaseGates.length ? (
          <>
            <p>The load file is held until these requirements are satisfied:</p>
            <ul>
              {state.releaseGates.map((reason) => (
                <li key={reason}>{reason}</li>
              ))}
            </ul>
          </>
        ) : (
          <p>
            The configured preparation checks passed. An independent approver
            can create the load file and its audit evidence.
          </p>
        )}
        <div className="s-actions">
          <button
            className="s-button"
            disabled={busy || !canApprove || !!state.releaseGates.length}
            onClick={() =>
              perform(
                "release",
                {},
                "Approved load file and evidence archive created.",
              )
            }
          >
            Approve and create release
          </button>
          {currentRelease && !state.releaseGates.length && (
            <>
              <a
                className="s-button secondary"
                href={`/api/studio/release/${currentRelease.id}/csv`}
              >
                Load CSV
              </a>
              <a
                className="s-button secondary"
                href={`/api/studio/release/${currentRelease.id}/zip`}
              >
                Evidence ZIP
              </a>
            </>
          )}
          <button
            className="s-button secondary"
            onClick={() => navigate("releases")}
          >
            Release history
          </button>
        </div>
        <p>
          Upload only the approved Load CSV through your qualified FCCS Data
          Exchange integration. This app does not connect to Oracle or run
          consolidation.
        </p>
      </Panel>
      <Panel title="Check the data returned from FCCS">
        <p>
          After loading in FCCS, export the loaded input cells in the qualified
          column layout and upload them here. The app compares every
          full-dimensional cell to the release and reports missing cells, extra
          cells, duplicates and exact amount differences.
        </p>
        <div className="s-form-grid">
          <label className="s-field">
            <span>Release to compare</span>
            <select
              aria-label="Automatic return release"
              value={releaseId}
              onChange={(e) => setSelectedRelease(e.target.value)}
            >
              <option value="">Choose a release</option>
              {state.releases.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.id.slice(0, 8)} · {new Date(r.at).toLocaleString()}
                </option>
              ))}
            </select>
          </label>
          <label className="s-field">
            <span>FCCS returned input CSV</span>
            <input
              aria-label="Upload FCCS return and compare"
              type="file"
              accept=".csv,text/csv"
              disabled={busy || !canPrepare || !releaseId}
              onChange={uploadReturn}
            />
          </label>
        </div>
        {verification && (
          <>
            <p>
              Input-cell comparison: <Status value={verification.status} />
            </p>
            {findings(verification.findings)}
          </>
        )}
        <button
          className="s-button secondary"
          onClick={() => navigate("verification")}
        >
          Check consolidated results with approved expectations
        </button>
      </Panel>
    </>
  );
}
