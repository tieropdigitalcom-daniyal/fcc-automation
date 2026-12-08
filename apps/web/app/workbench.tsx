"use client";
import { useEffect, useRef, useState } from "react";
import type { ChangeEvent, ReactNode } from "react";
import {
  Activity,
  ArrowDownToLine,
  BookOpen,
  CheckCircle2,
  ClipboardCheck,
  FileCheck2,
  Files,
  FolderArchive,
  LayoutDashboard,
  ListChecks,
  LoaderCircle,
  LockKeyhole,
  Menu,
  RefreshCw,
  Settings2,
  ShieldCheck,
  SlidersHorizontal,
  Upload,
  WandSparkles,
  X,
} from "lucide-react";
import type { Actor } from "../lib/studio/model";
import type { Finding, Profile, Rule, Scope } from "../lib/studio/schema";
import { profileSchema } from "../lib/studio/schema";
import type { publicState } from "../lib/studio/service";
import AutomaticView from "./automatic-view";
import { readApiResponse } from "../lib/studio/client-response";
type State = ReturnType<typeof publicState>;
type Page =
  | "automatic"
  | "overview"
  | "application"
  | "files"
  | "rules"
  | "validation"
  | "corrections"
  | "releases"
  | "verification"
  | "audit"
  | "guide";
const navigation = [
  { id: "automatic", title: "Automatic validation", icon: FileCheck2 },
  { id: "overview", title: "Close overview", icon: LayoutDashboard },
  { id: "application", title: "Application setup", icon: Settings2 },
  { id: "files", title: "Files & period", icon: Files },
  { id: "rules", title: "Optional custom rules", icon: SlidersHorizontal },
  { id: "validation", title: "Run validation", icon: ListChecks },
  { id: "corrections", title: "Review corrections", icon: WandSparkles },
  { id: "releases", title: "Release files", icon: FolderArchive },
  { id: "verification", title: "Verify FCCS results", icon: ClipboardCheck },
  { id: "audit", title: "Audit history", icon: Activity },
  { id: "guide", title: "How to use", icon: BookOpen },
] as const;
const aliases: Record<string, Page> = {
  sources: "files",
  connections: "application",
  administration: "application",
  runs: "validation",
  reconciliation: "verification",
  journals: "validation",
  intercompany: "validation",
  currency: "files",
  exceptions: "corrections",
  history: "audit",
  reports: "releases",
  policies: "rules",
  jobs: "overview",
};
const fileKinds = [
  ["source", "Source GL / trial balance"],
  ["coverage", "Independent source control totals"],
  ["rates", "Period exchange rates"],
  ["golden_source", "Qualification: approved source"],
  ["golden_target", "Qualification: accepted target"],
  ["returned", "FCCS returned input cells"],
  ["expected_result", "Expected consolidated results"],
  ["returned_result", "FCCS consolidated results"],
];
const descriptions: Record<Page, string> = {
  automatic: "Upload files, review automatic checks, and download an approved load file for FCCS Data Exchange.",
  overview:
    "Prepare a complete period, resolve exceptions, and release evidence you can trace.",
  application:
    "Mirror the application and integration format you actually use in FCCS.",
  files:
    "Keep original evidence, choose a period, and upload the files that support it.",
  rules:
    "Define exact controls and prove that each custom rule catches an error.",
  validation:
    "Every result is calculated from your current files and saved configuration.",
  corrections:
    "Review the original value, proposed change, and reason before applying it.",
  releases:
    "Download a load file only after all required preparation controls pass.",
  verification:
    "Compare the actual FCCS output with approved expectations at every cell.",
  audit:
    "A chronological, attributable record of preparation, approval and release.",
  guide: "A file-based workflow from source evidence to returned FCCS results.",
};
const time = (value: string) => new Date(value).toLocaleString();
const short = (value: string) => value.slice(0, 12);
async function readCsvFile(file?: File): Promise<string> {
  if (!file) return "";
  if (file.size > 2 * 1024 * 1024)
    throw new Error("Each file must be at most 2 MB.");
  try {
    // Preserve a UTF-8 BOM and reject invalid bytes instead of replacing source evidence.
    return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(
      await file.arrayBuffer(),
    );
  } catch {
    throw new Error(
      "CSV files must use valid UTF-8 encoding. Export the source as UTF-8 CSV.",
    );
  }
}
function Badge({ value }: { value: string }) {
  return (
    <span
      className={
        "s-badge " +
        (["PASS", "Approved", "Ready"].includes(value)
          ? "good"
          : ["FAIL", "Error"].includes(value)
            ? "bad"
            : "neutral")
      }
    >
      {value}
    </span>
  );
}
function Panel({
  title,
  sub,
  children,
  action,
}: {
  title: string;
  sub?: string;
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <section className="s-panel">
      <div className="s-panel-head">
        <div>
          <h2>{title}</h2>
          {sub && <p>{sub}</p>}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}
function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="s-field">
      <span>{label}</span>
      {children}
    </label>
  );
}
function Empty({ children }: { children: ReactNode }) {
  return (
    <div className="s-empty">
      <FileCheck2 size={28} />
      <p>{children}</p>
    </div>
  );
}
function Findings({ items }: { items: Finding[] }) {
  const [filter, setFilter] = useState("issues");
  const visible = items.filter(
    (f) =>
      filter === "all" ||
      (filter === "issues" ? f.status !== "PASS" : f.status === filter),
  );
  return (
    <>
      <div className="s-toolbar">
        <label>
          Show{" "}
          <select
            aria-label="Filter findings"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          >
            <option value="issues">Errors & missing evidence</option>
            <option value="all">All findings</option>
            <option value="FAIL">Failed</option>
            <option value="BLOCKED">Blocked</option>
            <option value="PASS">Passed</option>
          </select>
        </label>
        <span>{visible.length} displayed</span>
      </div>
      {!visible.length ? (
        <Empty>No findings in this view.</Empty>
      ) : (
        <div className="s-table-wrap">
          <table>
            <thead>
              <tr>
                <th>Control / location</th>
                <th>Result</th>
                <th>Finding</th>
                <th>Expected</th>
                <th>Actual / difference</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((f, i) => (
                <tr key={f.id + i}>
                  <td>
                    <strong>{f.check}</strong>
                    {f.file && (
                      <small>
                        {f.file} · line {f.line}
                        {f.field ? " · " + f.field : ""}
                      </small>
                    )}
                    {f.pov && (
                      <details>
                        <summary>Dimension scope</summary>
                        <pre>{JSON.stringify(f.pov, null, 2)}</pre>
                      </details>
                    )}
                  </td>
                  <td>
                    <Badge value={f.status} />
                  </td>
                  <td>{f.message}</td>
                  <td className="s-money">{f.expected ?? "—"}</td>
                  <td className="s-money">
                    {f.actual ?? "—"}
                    {f.difference !== undefined && (
                      <small>Δ {f.difference}</small>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
export default function Workbench({ section }: { section: string }) {
  const initial = navigation.some((n) => n.id === section)
    ? (section as Page)
    : aliases[section] || "overview";
  const [page, setPage] = useState<Page>(initial),
    [open, setOpen] = useState(false);
  const [state, setState] = useState<State | null>(null),
    stateRef = useRef<State | null>(null);
  const [actor, setActor] = useState<Actor | null>(null),
    [csrf, setCsrf] = useState(""),
    [mode, setMode] = useState("unknown"),
    [storage, setStorage] = useState(""),
    [auditValid, setAuditValid] = useState(true);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [auth, setAuth] = useState(false),
    [loading, setLoading] = useState(true);
  const [draft, setDraft] = useState<Profile | null>(null),
    [jsonDraft, setJsonDraft] = useState(""),
    [scope, setScope] = useState<Scope | null>(null);
  const [kind, setKind] = useState("source"),
    [ref, setRef] = useState(""),
    [expectedRef, setExpectedRef] = useState(""),
    [releaseId, setReleaseId] = useState("");
  const [dimensionName, setDimensionName] = useState(""),
    [dimensionMembers, setDimensionMembers] = useState("");
  const [mapping, setMapping] = useState({
    dimension: "account",
    from: "",
    to: "",
  });
  const [rule, setRule] = useState<Rule>({
    id: "",
    name: "",
    type: "sum_zero",
    filter: {},
    groupBy: ["entity", "currency", "scenario", "year", "period"],
    expected: "0",
    memberDimension: "account",
    member: "",
  });
  const [ruleFilter, setRuleFilter] = useState("{}"),
    [testRule, setTestRule] = useState(""),
    [passCsv, setPassCsv] = useState(""),
    [failCsv, setFailCsv] = useState("");
  const [manual, setManual] = useState({
    fileId: "",
    line: "2",
    field: "amount",
    after: "",
    reason: "",
  });
  const [loginId, setLoginId] = useState(""),
    [password, setPassword] = useState("");
  const canPrepare = actor && ["preparer", "admin"].includes(actor.role),
    canApprove = actor && ["approver", "admin"].includes(actor.role);
  function putState(next: State) {
    stateRef.current = next;
    setState(next);
  }
  async function refresh() {
    const response = await fetch("/api/studio/state", { cache: "no-store" }),
      data = await readApiResponse(response, "workspace /api/studio/state");
    if (response.status === 401) {
      stateRef.current = null;
      setState(null);
      setActor(null);
      setCsrf("");
      setAuth(true);
      setMode("production");
      setLoading(false);
      return;
    }
    if (!response.ok)
      throw new Error(data.detail || "Unable to load workspace.");
    putState(data.state);
    setActor(data.actor);
    setCsrf(data.csrf);
    setMode(data.mode);
    setStorage(data.storage);
    setAuditValid(data.auditValid);
    setAuth(false);
    setLoading(false);
  }
  useEffect(() => {
    refresh().catch((e) => {
      setError(e.message);
      setLoading(false);
    });
  }, []);
  const config = state?.configs.find((c) => c.id === state.activeConfigId),
    run = state?.runs.at(-1);
  useEffect(() => {
    if (config) {
      setDraft(structuredClone(config.profile));
      setJsonDraft(JSON.stringify(config.profile, null, 2));
    } else if (state)
      fetch("/api/studio/profile-template")
        .then((r) => r.json())
        .then((p) => {
          setDraft(p);
          setJsonDraft(JSON.stringify(p, null, 2));
        })
        .catch(() => setError("Unable to load the configuration template."));
  }, [state?.activeConfigId, Boolean(state)]);
  useEffect(() => {
    if (state) setScope(structuredClone(state.scope));
  }, [
    state?.scope.scenario,
    state?.scope.year,
    state?.scope.period,
    state?.scope.entities.join("|"),
  ]);
  useEffect(() => {
    if (!releaseId && state?.releases.length)
      setReleaseId(state.releases.at(-1)!.id);
  }, [state?.releases.length, releaseId]);
  async function request(endpoint: string, payload: Record<string, unknown>) {
    const response = await fetch("/api/studio/" + endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-FCCS-CSRF": csrf },
        body: JSON.stringify(payload),
      }),
      data = await readApiResponse(response, "/api/studio/" + endpoint);
    if (!response.ok) {
      if (endpoint !== "login" && (response.status === 401 ||
        (response.status === 403 && data.detail === "Security token is invalid. Reload this page."))) {
        // Refresh the session without replaying a financial mutation.
        await refresh();
        throw new Error("Your session changed. Review the refreshed workspace and try the action again.");
      }
      throw new Error(data.detail || "Request failed.");
    }
    return data;
  }
  async function perform(
    action: string,
    payload: Record<string, unknown> = {},
    message = "Saved successfully.",
  ) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const data = await request("action", {
        ...payload,
        action,
        revision: stateRef.current?.revision,
      });
      putState(data.state);
      setAuditValid(data.auditValid);
      setNotice(message);
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  }
  async function sessionAction(
    endpoint: string,
    payload: Record<string, unknown>,
  ) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await request(endpoint, payload);
      setPassword("");
      // Authentication succeeded; a subsequent database failure belongs on the
      // workspace connection screen, not the password form.
      if (endpoint === "login") setAuth(false);
      await refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  function go(next: Page) {
    setPage(next);
    setOpen(false);
    setNotice("");
    window.history.replaceState(
      null,
      "",
      next === "automatic" ? "/" : "/" + next,
    );
  }
  function edit(update: Partial<Profile>) {
    if (draft) setDraft({ ...draft, ...update });
  }
  async function upload(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files || []);
    event.target.value = "";
    try {
      for (const file of files) {
        if (
          !(await perform(
            "upload",
            { kind, name: file.name, content: await readCsvFile(file) },
            "Original file saved. Run validation to check it.",
          ))
        )
          break;
      }
    } catch (e) {
      setError((e as Error).message);
    }
  }
  const button = (
    label: string,
    action: () => void,
    disabled = false,
    secondary = false,
  ) => (
    <button
      className={secondary ? "s-button secondary" : "s-button"}
      onClick={action}
      disabled={busy || disabled}
    >
      {label}
    </button>
  );
  function configForm() {
    if (!draft) return <Empty>Loading configuration…</Empty>;
    return (
      <>
        <Panel
          title="Application profile"
          sub="Save creates a new version. Approval and qualification belong to that exact version."
          action={
            <div className="s-actions">
              {config && (
                <Badge
                  value={
                    config.approvedBy ? "Approved" : "Draft v" + config.version
                  }
                />
              )}
              <button
                className="s-button"
                disabled={busy || !canPrepare}
                onClick={() =>
                  perform(
                    "save_config",
                    { profile: draft },
                    "New configuration version saved. Qualify and approve it before release.",
                  )
                }
              >
                Save new version
              </button>
            </div>
          }
        >
          <div className="s-form-grid">
            <Field label="Profile name">
              <input
                value={draft.name}
                onChange={(e) => edit({ name: e.target.value })}
              />
            </Field>
            <Field label="FCCS application">
              <input
                value={draft.application}
                onChange={(e) => edit({ application: e.target.value })}
              />
            </Field>
            <Field label="Cube">
              <input
                value={draft.cube}
                onChange={(e) => edit({ cube: e.target.value })}
              />
            </Field>
          </div>
          <div className="s-callout">
            Member names must match FCCS exactly. Import your metadata into this
            profile; conditional dimensions and custom dimensions must match
            your application. The provided names are synthetic examples.
          </div>
          <div className="s-dimensions">
            {Object.entries(draft.dimensions).map(([d, members]) => (
              <Field label={d + " · " + members.length + " members"} key={d}>
                <textarea
                  rows={3}
                  value={members.join("\n")}
                  onChange={(e) =>
                    edit({
                      dimensions: {
                        ...draft.dimensions,
                        [d]: e.target.value.split("\n"),
                      },
                    })
                  }
                />
              </Field>
            ))}
          </div>
          <div className="s-form-grid">
            <Field label="New custom dimension key">
              <input
                placeholder="department"
                value={dimensionName}
                onChange={(e) => setDimensionName(e.target.value)}
              />
            </Field>
            <Field label="Members, one per line">
              <textarea
                rows={2}
                value={dimensionMembers}
                onChange={(e) => setDimensionMembers(e.target.value)}
              />
            </Field>
            <div className="s-field">
              <span>Add to dimensions and export</span>
              {button(
                "Add custom dimension",
                () => {
                  if (
                    !/^[a-z][a-z0-9_]*$/.test(dimensionName) ||
                    draft.dimensions[dimensionName]
                  ) {
                    setError("Use a new lowercase dimension key.");
                    return;
                  }
                  edit({
                    dimensions: {
                      ...draft.dimensions,
                      [dimensionName]: dimensionMembers
                        .split("\n")
                        .map((x) => x.trim())
                        .filter(Boolean),
                    },
                    export: {
                      ...draft.export,
                      columns: [
                        ...draft.export.columns,
                        { field: dimensionName, header: dimensionName },
                      ],
                    },
                  });
                  setDimensionName("");
                  setDimensionMembers("");
                },
                false,
                true,
              )}
            </div>
          </div>
          <h3>Entity base currencies</h3>
          <div className="s-form-grid">
            {draft.dimensions.entity?.map((e) => (
              <Field key={e} label={e}>
                <select
                  value={draft.entityCurrencies[e] || ""}
                  onChange={(v) =>
                    edit({
                      entityCurrencies: {
                        ...draft.entityCurrencies,
                        [e]: v.target.value,
                      },
                    })
                  }
                >
                  <option value="">Choose currency</option>
                  {draft.dimensions.currency?.map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </select>
              </Field>
            ))}
          </div>
        </Panel>
        <Panel
          title="Source mappings & defaults"
          sub="Approved mappings are applied consistently. Unknown source members fail validation."
        >
          <div className="s-form-grid">
            <Field label="Dimension">
              <select
                value={mapping.dimension}
                onChange={(e) =>
                  setMapping({ ...mapping, dimension: e.target.value, to: "" })
                }
              >
                {Object.keys(draft.dimensions).map((d) => (
                  <option key={d}>{d}</option>
                ))}
              </select>
            </Field>
            <Field label="Source member">
              <input
                value={mapping.from}
                onChange={(e) =>
                  setMapping({ ...mapping, from: e.target.value })
                }
              />
            </Field>
            <Field label="FCCS member">
              <select
                value={mapping.to}
                onChange={(e) => setMapping({ ...mapping, to: e.target.value })}
              >
                <option value="">Choose member</option>
                {draft.dimensions[mapping.dimension]?.map((m) => (
                  <option key={m}>{m}</option>
                ))}
              </select>
            </Field>
          </div>
          {button(
            "Add mapping to draft",
            () => {
              edit({
                mappings: {
                  ...draft.mappings,
                  [mapping.dimension]: {
                    ...draft.mappings[mapping.dimension],
                    [mapping.from]: mapping.to,
                  },
                },
              });
              setMapping({ ...mapping, from: "", to: "" });
            },
            !mapping.from || !mapping.to,
            true,
          )}
          {Object.entries(draft.mappings).map(([d, mappings]) =>
            Object.entries(mappings).map(([from, to]) => (
              <div className="s-row" key={d + from}>
                <span>
                  <strong>{d}</strong> · {from} → {to}
                </span>
                <button
                  className="s-link"
                  onClick={() => {
                    const next = structuredClone(draft.mappings);
                    delete next[d][from];
                    edit({ mappings: next });
                  }}
                >
                  Remove
                </button>
              </div>
            )),
          )}
          <details>
            <summary>Column names, defaults and sign conventions</summary>
            <div className="s-table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Canonical field</th>
                    <th>Source CSV column</th>
                    <th>Default if column is absent</th>
                  </tr>
                </thead>
                <tbody>
                  {[
                    ...Object.keys(draft.dimensions),
                    "amount",
                    "source_id",
                    "record_id",
                    "journal_id",
                  ].map((d) => (
                    <tr key={d}>
                      <td>{d}</td>
                      <td>
                        <input
                          aria-label={"Source column " + d}
                          value={draft.sourceColumns[d] || ""}
                          placeholder={d}
                          onChange={(e) => {
                            const next = { ...draft.sourceColumns };
                            if (e.target.value) next[d] = e.target.value;
                            else delete next[d];
                            edit({ sourceColumns: next });
                          }}
                        />
                      </td>
                      <td>
                        {draft.dimensions[d] ? (
                          <select
                            aria-label={"Default " + d}
                            value={draft.defaults[d] || ""}
                            onChange={(e) => {
                              const next = { ...draft.defaults };
                              if (e.target.value) next[d] = e.target.value;
                              else delete next[d];
                              edit({ defaults: next });
                            }}
                          >
                            <option value="">Require source value</option>
                            {draft.dimensions[d].map((m) => (
                              <option key={m}>{m}</option>
                            ))}
                          </select>
                        ) : (
                          "Required in source (journal ID when enabled)"
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="s-form-grid">
              {draft.dimensions.account.map((a) => (
                <Field key={a} label={"Sign for " + a}>
                  <select
                    value={draft.signs[a] || "1"}
                    onChange={(e) =>
                      edit({
                        signs: {
                          ...draft.signs,
                          [a]: e.target.value as "1" | "-1",
                        },
                      })
                    }
                  >
                    <option value="1">Keep sign</option>
                    <option value="-1">Reverse sign</option>
                  </select>
                </Field>
              ))}
            </div>
          </details>
        </Panel>
        <Panel
          title="Data Exchange output"
          sub="Use the headers and delimiter from a file accepted by your integration. This is a configurable CSV, not a universal FCCS format."
        >
          <div className="s-form-grid">
            <Field label="Load behavior">
              <select
                value={draft.export.loadMode}
                onChange={(e) =>
                  edit({
                    export: {
                      ...draft.export,
                      loadMode: e.target.value as "Merge" | "Replace",
                    },
                  })
                }
              >
                <option>Replace</option>
                <option>Merge</option>
              </select>
            </Field>
            <Field label="Delimiter">
              <select
                value={draft.export.delimiter}
                onChange={(e) =>
                  edit({
                    export: {
                      ...draft.export,
                      delimiter: e.target.value as "," | ";" | "\t",
                    },
                  })
                }
              >
                <option value=",">Comma</option>
                <option value=";">Semicolon</option>
                <option value={"\t"}>Tab</option>
              </select>
            </Field>
          </div>
          <div className="s-form-grid">
            {draft.export.columns.map((c, i) => (
              <Field key={c.field} label={c.field}>
                <input
                  value={c.header}
                  onChange={(e) =>
                    edit({
                      export: {
                        ...draft.export,
                        columns: draft.export.columns.map((v, j) =>
                          j === i ? { ...v, header: e.target.value } : v,
                        ),
                      },
                    })
                  }
                />
              </Field>
            ))}
          </div>
          <p className="s-muted">
            Load behavior is recorded in the manifest. You must select the same
            behavior in Data Exchange. Configure column order and advanced
            fields in the JSON editor below.
          </p>
        </Panel>
        <Panel
          title="Qualify & approve this version"
          sub="Upload golden source and accepted target files in Files & period. Qualification compares every cell and proves a 0.01 change is detected."
        >
          <Field label="Accepted Oracle job / integration / approval reference">
            <textarea
              rows={2}
              value={ref}
              onChange={(e) => setRef(e.target.value)}
              placeholder="Use an actual successful Oracle load job and integration reference. For demo: Synthetic sample qualification only."
            />
          </Field>
          <div className="s-actions">
            {button(
              "Qualify output format",
              () =>
                perform(
                  "qualify",
                  { reference: ref },
                  "Golden file comparison and negative cent test passed.",
                ),
              !canPrepare || !config || Boolean(config.approvedBy),
            )}
            {button(
              "Approve configuration",
              () =>
                perform(
                  "approve_config",
                  {},
                  "Configuration approved by a separate reviewer.",
                ),
              !canApprove || !config || Boolean(config.approvedBy),
              true,
            )}
          </div>
          {config?.qualification && (
            <div className="s-callout success">
              Qualified {time(config.qualification.at)} by{" "}
              {config.qualification.by}. Reference:{" "}
              {config.qualification.reference}.{" "}
              {config.approvedBy
                ? "Approved by " + config.approvedBy
                : "Awaiting independent approval."}
            </div>
          )}
        </Panel>
        <Panel title="Import / export configuration">
          <div className="s-actions">
            <label className="s-button secondary">
              Import profile JSON
              <input
                hidden
                type="file"
                accept=".json"
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  if (f) {
                    try {
                      if (f.size > 2 * 1024 * 1024)
                        throw new Error("Profile exceeds 2 MB");
                      const p = profileSchema.parse(JSON.parse(await f.text()));
                      setDraft(p);
                      setJsonDraft(JSON.stringify(p, null, 2));
                      setNotice(
                        "Profile loaded into the draft. Save a version to validate it.",
                      );
                    } catch {
                      setError("Invalid profile JSON.");
                    }
                  }
                }}
              />
            </label>
            {button(
              "Download profile JSON",
              () => {
                const url = URL.createObjectURL(
                  new Blob([JSON.stringify(draft, null, 2)], {
                    type: "application/json",
                  }),
                );
                const link = document.createElement("a");
                link.href = url;
                link.download = "fccs-profile.json";
                link.click();
                setTimeout(() => URL.revokeObjectURL(url), 1000);
              },
              false,
              true,
            )}
            {button(
              "Update JSON from form",
              () => setJsonDraft(JSON.stringify(draft, null, 2)),
              false,
              true,
            )}
          </div>
          <details>
            <summary>Advanced profile JSON</summary>
            <textarea
              className="s-code"
              rows={18}
              value={jsonDraft}
              onChange={(e) => setJsonDraft(e.target.value)}
              aria-label="Profile JSON"
            />
            {button(
              "Apply JSON to draft",
              () => {
                try {
                  const p = profileSchema.parse(JSON.parse(jsonDraft));
                  setDraft(p);
                  setNotice(
                    "Draft updated. Save a new version to validate all settings.",
                  );
                } catch {
                  setError(
                    "Invalid profile structure. Use the full profile template.",
                  );
                }
              },
              false,
              true,
            )}
          </details>
        </Panel>
      </>
    );
  }
  if (loading)
    return (
      <main className="s-loading">
        <LoaderCircle className="s-spin" />
        <h1>Opening your close workspace</h1>
        <p>Loading saved files and configuration.</p>
      </main>
    );
  if (auth)
    return (
      <main className="s-login">
        <div className="s-brand-mark">
          <ShieldCheck size={28} />
        </div>
        <h1>FCCS file workbench</h1>
        <p>Sign in to your organisation’s preparation and review workspace.</p>
        {error && (
          <div role="alert" className="s-alert error">
            {error}
          </div>
        )}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            sessionAction("login", { id: loginId, password });
          }}
        >
          <Field label="User ID">
            <input
              autoComplete="username"
              value={loginId}
              onChange={(e) => setLoginId(e.target.value)}
              required
            />
          </Field>
          <Field label="Password">
            <input
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
          </Field>
          <button className="s-button" disabled={busy}>
            {busy ? "Signing in…" : "Sign in"}
          </button>
        </form>
        <p className="s-muted">
          Accounts are configured by your administrator. No Oracle credentials
          are needed.
        </p>
      </main>
    );
  if (!state)
    return (
      <main className="s-login">
        <h1>Workspace unavailable</h1>
        <p role="alert">{error || "The server could not open your workspace."}</p>
        <p>No workspace or account role has been loaded. Check the server connection and retry.</p>
        <button className="s-button" disabled={busy} onClick={async () => {
          setBusy(true); setError("");
          try { await refresh(); } catch (e) { setError((e as Error).message); }
          finally { setBusy(false); }
        }}>Retry connection</button>
      </main>
    );
  return (
    <div className="s-app">
      <aside className={"s-sidebar " + (open ? "is-open" : "")}>
        <div className="s-brand">
          <div className="s-brand-mark">
            <ShieldCheck size={24} />
          </div>
          <div>
            FCCS<span>FILE WORKBENCH</span>
          </div>
          <button
            className="s-mobile"
            aria-label="Close navigation"
            onClick={() => setOpen(false)}
          >
            <X />
          </button>
        </div>
        <div className="s-nav-label">PERIOD CLOSE</div>
        <nav>
          {navigation.map((item) => (
            <button
              key={item.id}
              className={page === item.id ? "active" : ""}
              onClick={() => go(item.id)}
            >
              <item.icon size={19} />
              {item.title}
              {item.id === "corrections" &&
              state?.proposals.filter((p) => !p.approvedBy).length ? (
                <em>{state.proposals.filter((p) => !p.approvedBy).length}</em>
              ) : null}
            </button>
          ))}
        </nav>
        <div className="s-sidebar-bottom">
          <LockKeyhole size={19} />
          <div>
            Files in. Evidence out.<span>No Oracle connection</span>
          </div>
        </div>
      </aside>
      <div className="s-main">
        <header className="s-topbar">
          <div className="s-breadcrumb">
            <button
              className="s-mobile"
              aria-label="Open navigation"
              onClick={() => setOpen(true)}
            >
              <Menu />
            </button>
            <span>Workspace</span>
            <span>/</span>
            <strong>{config?.profile.name || "New application"}</strong>
          </div>
          <div className="s-user">
            <span className="s-avatar">{actor?.name?.[0] || "U"}</span>
            {mode === "demo" ? (
              <select
                aria-label="Demo identity"
                value={actor?.id || ""}
                disabled={busy}
                onChange={(e) =>
                  sessionAction("demo-role", { actorId: e.target.value })
                }
              >
                <option value="demo-preparer">Demo preparer</option>
                <option value="demo-approver">Demo approver</option>
              </select>
            ) : (
              <>
                <span>
                  {actor?.name}
                  <small>{actor?.role}</small>
                </span>
                <button
                  className="s-link"
                  onClick={() => sessionAction("logout", {})}
                >
                  Sign out
                </button>
              </>
            )}
          </div>
        </header>
        {mode === "demo" && (
          <div className="s-demo">
            <strong>Demonstration workspace</strong>
            <span>
              Use synthetic files only. Local demo storage can be lost on
              redeploy; production requires configured accounts and PostgreSQL.
            </span>
          </div>
        )}
        <main className="s-content">
          <div className="s-page-head">
            <div>
              <div className="s-eyebrow">FILE-BASED FINANCIAL CONTROL</div>
              <h1>{navigation.find((n) => n.id === page)?.title}</h1>
              <p>{descriptions[page]}</p>
            </div>
            <div className="s-actions">
              <button
                className="s-icon-button"
                aria-label="Refresh workspace"
                disabled={busy}
                onClick={() => {
                  setError("");
                  refresh().catch((e) => setError(e.message));
                }}
              >
                <RefreshCw size={18} />
              </button>
              <a className="s-button secondary" href="/api/studio/templates">
                <ArrowDownToLine size={17} />
                Sample files
              </a>
            </div>
          </div>
          {error && (
            <div className="s-alert error" role="alert">
              <strong>Action needs attention</strong>
              <span>{error}</span>
              <button aria-label="Dismiss error" onClick={() => setError("")}>
                <X size={18} />
              </button>
            </div>
          )}
          {notice && (
            <div className="s-alert success" role="status">
              <CheckCircle2 size={19} />
              <span>{notice}</span>
            </div>
          )}
          {busy && (
            <div className="s-progress" role="status">
              <LoaderCircle size={16} className="s-spin" />
              Saving and checking evidence…
            </div>
          )}
          {!state ? (
            <Panel title="Workspace unavailable">
              <p>Check the server configuration, then refresh. {error}</p>
            </Panel>
          ) : (
            <>
              {page === "automatic" && <AutomaticView state={state} busy={busy} canPrepare={Boolean(canPrepare)} canApprove={Boolean(canApprove)} perform={perform} navigate={go} findings={(items) => <Findings items={items} />} error={setError} />}
              {page === "overview" && (
                <>
                  <div className="s-hero">
                    <div>
                      <span className="s-eyebrow">
                        YOUR CLOSE, UNDER CONTROL
                      </span>
                      <h2>
                        Make every loaded
                        <br />
                        number traceable.
                      </h2>
                      <p>
                        Prepare source files, check the complete period, and
                        send an approved release to FCCS.
                      </p>
                      <div className="s-actions">
                        {button(
                          config
                            ? "Open period files"
                            : mode === "demo"
                              ? "Load synthetic example"
                              : "Configure application",
                          () => {
                            if (config) go("files");
                            else if (mode === "demo")
                              perform(
                                "seed_demo",
                                {},
                                "Synthetic files loaded with one intentional whitespace error. Follow the workflow below.",
                              );
                            else go("application");
                          },
                          !canPrepare,
                        )}
                        {button(
                          "View workflow",
                          () => go("guide"),
                          false,
                          true,
                        )}
                      </div>
                    </div>
                    <div className="s-hero-card">
                      <ShieldCheck size={30} />
                      <span>RELEASE GATE</span>
                      <strong>
                        {state.releaseGates.length
                          ? "Evidence required"
                          : "Ready for review"}
                      </strong>
                      <p>
                        {state.releaseGates.length
                          ? state.releaseGates[0]
                          : "All configured pre-load controls passed. Approver can create a release."}
                      </p>
                    </div>
                  </div>
                  <div className="s-stats">
                    {[
                      [
                        "Active files",
                        state.files.filter((f) => f.active).length,
                        "Original evidence retained",
                      ],
                      [
                        "Passing findings",
                        run?.counts.PASS ?? "—",
                        "Latest saved validation",
                      ],
                      [
                        "Errors / blocked",
                        run ? run.counts.FAIL + run.counts.BLOCKED : "—",
                        "Every issue needs resolution",
                      ],
                      [
                        "Approved releases",
                        state.releases.length,
                        "Immutable output packages",
                      ],
                    ].map(([title, value, hint]) => (
                      <div className="s-stat" key={String(title)}>
                        <span>{title}</span>
                        <strong>{value}</strong>
                        <small>{hint}</small>
                      </div>
                    ))}
                  </div>
                  <div className="s-two">
                    <Panel
                      title="Period readiness"
                      sub={
                        state.scope.scenario +
                        " · " +
                        state.scope.year +
                        " · " +
                        state.scope.period
                      }
                    >
                      {[
                        [
                          "Application",
                          config
                            ? "Version " +
                              config.version +
                              (config.approvedBy
                                ? " · approved"
                                : " · approval required")
                            : "Not configured",
                          "application",
                        ],
                        [
                          "Evidence",
                          state.files.filter(
                            (f) => f.active && f.kind === "source",
                          ).length + " source files",
                          "files",
                        ],
                        [
                          "Validation",
                          run ? run.status + " · " + time(run.at) : "Not run",
                          "validation",
                        ],
                        [
                          "Release",
                          state.releaseGates.length + " open gate requirements",
                          "releases",
                        ],
                      ].map(([title, value, target]) => (
                        <button
                          className="s-workflow-row"
                          key={title}
                          onClick={() => go(target as Page)}
                        >
                          <div>
                            <strong>{title}</strong>
                            <span>{value}</span>
                          </div>
                          <FileCheck2 size={20} />
                        </button>
                      ))}
                    </Panel>
                    <Panel title="What a passed result means">
                      <p>
                        All configured checks passed for the exact files and
                        configuration in the release.
                      </p>
                      <p>
                        FCCS loading, translation, elimination and consolidation
                        still run in Oracle. Upload the resulting cells here to
                        independently compare the outcome.
                      </p>
                      <div className="s-callout">
                        Unconfigured business logic cannot be certified. Add it
                        as a supported rule, or record it as a required
                        unsupported control to block release.
                      </div>
                    </Panel>
                  </div>
                </>
              )}
              {page === "application" && configForm()}
              {page === "files" && (
                <>
                  <Panel
                    title="Close scope"
                    sub="Validate one scenario, year and period at a time. Old files remain preserved; deactivate files outside the new scope."
                  >
                    {scope && (
                      <>
                        <div className="s-form-grid">
                          {(["scenario", "year", "period"] as const).map(
                            (d) => (
                              <Field key={d} label={d}>
                                <input
                                  value={scope[d]}
                                  onChange={(e) =>
                                    setScope({ ...scope, [d]: e.target.value })
                                  }
                                />
                              </Field>
                            ),
                          )}
                          <Field label="Expected entities, comma separated">
                            <input
                              value={scope.entities.join(",")}
                              onChange={(e) =>
                                setScope({
                                  ...scope,
                                  entities: e.target.value
                                    .split(",")
                                    .map((x) => x.trim()),
                                })
                              }
                            />
                          </Field>
                        </div>
                        {button(
                          "Save period scope",
                          () =>
                            perform(
                              "set_scope",
                              { scope },
                              "Period scope saved. Revalidate current files.",
                            ),
                          !canPrepare,
                        )}
                      </>
                    )}
                  </Panel>
                  <Panel
                    title="Upload evidence"
                    sub="UTF-8 CSV · maximum 2 MB per file and 10,000 source records per validation. Uploads stay in this web application."
                  >
                    <div className="s-upload">
                      <Upload size={30} />
                      <div>
                        <h3>Choose the evidence type</h3>
                        <p>
                          Source files are combined. A new file with the same
                          name replaces the active version while preserving the
                          original.
                        </p>
                      </div>
                      <select
                        aria-label="Evidence type"
                        value={kind}
                        onChange={(e) => setKind(e.target.value)}
                      >
                        {fileKinds.map(([id, title]) => (
                          <option key={id} value={id}>
                            {title}
                          </option>
                        ))}
                      </select>
                      <label
                        className={
                          "s-button " + (busy || !canPrepare ? "disabled" : "")
                        }
                      >
                        Choose CSV files
                        <input
                          aria-label="Upload CSV files"
                          hidden
                          type="file"
                          accept=".csv,text/csv"
                          multiple={kind === "source"}
                          disabled={busy || !canPrepare}
                          onChange={upload}
                        />
                      </label>
                    </div>
                    <div className="s-callout">
                      Coverage must be independently obtained from the source:
                      source_id, entity, currency, row_count, total,
                      absolute_total. Do not manufacture totals from an
                      incomplete uploaded extract.
                    </div>
                  </Panel>
                  <Panel
                    title="Evidence inventory"
                    sub="Every replacement gets a new SHA-256 hash and keeps its previous version."
                  >
                    {!state.files.length ? (
                      <Empty>
                        Upload source files and supporting evidence to begin.
                      </Empty>
                    ) : (
                      <div className="s-table-wrap">
                        <table>
                          <thead>
                            <tr>
                              <th>File</th>
                              <th>Type</th>
                              <th>Version status</th>
                              <th>Provenance</th>
                              <th>Actions</th>
                            </tr>
                          </thead>
                          <tbody>
                            {[...state.files].reverse().map((f) => (
                              <tr key={f.id}>
                                <td>
                                  <a href={"/api/studio/file/" + f.id}>
                                    {f.name}
                                  </a>
                                  <small>
                                    {(f.bytes / 1024).toFixed(1)} KB · SHA{" "}
                                    {short(f.hash)}
                                  </small>
                                </td>
                                <td>
                                  {fileKinds.find(([k]) => k === f.kind)?.[1]}
                                </td>
                                <td>
                                  <Badge
                                    value={f.active ? "Active" : "Preserved"}
                                  />
                                </td>
                                <td>
                                  {f.uploadedBy}
                                  <small>
                                    {time(f.at)}
                                    {f.parentId ? " · approved correction" : ""}
                                  </small>
                                </td>
                                <td>
                                  {f.active &&
                                    button(
                                      "Deactivate",
                                      () =>
                                        perform(
                                          "deactivate",
                                          { fileId: f.id },
                                          "File deactivated. Its original evidence remains available.",
                                        ),
                                      !canPrepare,
                                      true,
                                    )}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </Panel>
                </>
              )}
              {page === "rules" && draft && (
                <>
                  <Panel
                    title="Built-in controls"
                    sub="These settings change your draft. Save a configuration version after editing."
                    action={button(
                      "Save rule configuration",
                      () =>
                        perform(
                          "save_config",
                          { profile: draft },
                          "Rule configuration version saved. Requalify and approve it.",
                        ),
                      !canPrepare,
                    )}
                  >
                    <div className="s-control-grid">
                      {[
                        ["Trial balance", "trialBalance", draft.trialBalance],
                        ["Journal balance", "journals", draft.journalBalance],
                        [
                          "Intercompany matching",
                          "intercompany",
                          draft.intercompany.enabled,
                        ],
                        ["Exchange rate coverage", "fx", draft.fx.enabled],
                      ].map(([label, id, checked]) => (
                        <div className="s-control" key={String(id)}>
                          <label>
                            <input
                              type="checkbox"
                              checked={Boolean(checked)}
                              onChange={(e) => {
                                if (id === "trialBalance")
                                  edit({ trialBalance: e.target.checked });
                                else if (id === "journals")
                                  edit({ journalBalance: e.target.checked });
                                else if (id === "intercompany")
                                  edit({
                                    intercompany: {
                                      ...draft.intercompany,
                                      enabled: e.target.checked,
                                    },
                                  });
                                else
                                  edit({
                                    fx: {
                                      ...draft.fx,
                                      enabled: e.target.checked,
                                    },
                                  });
                              }}
                            />
                            <strong>{label}</strong>
                          </label>
                          {!checked && (
                            <Field label="Reason this control does not apply">
                              <input
                                value={
                                  draft.exclusions[
                                    id as keyof Profile["exclusions"]
                                  ]
                                }
                                onChange={(e) =>
                                  edit({
                                    exclusions: {
                                      ...draft.exclusions,
                                      [String(id)]: e.target.value,
                                    },
                                  })
                                }
                              />
                            </Field>
                          )}
                        </div>
                      ))}
                    </div>
                    <details open>
                      <summary>Intercompany and FX configuration</summary>
                      <div className="s-form-grid">
                        <Field label="No-partner member">
                          <input
                            value={draft.intercompany.noPartner}
                            onChange={(e) =>
                              edit({
                                intercompany: {
                                  ...draft.intercompany,
                                  noPartner: e.target.value,
                                },
                              })
                            }
                          />
                        </Field>
                        <Field label="Reporting currency">
                          <select
                            value={draft.fx.reportingCurrency}
                            onChange={(e) =>
                              edit({
                                fx: {
                                  ...draft.fx,
                                  reportingCurrency: e.target.value,
                                },
                              })
                            }
                          >
                            {draft.dimensions.currency.map((c) => (
                              <option key={c}>{c}</option>
                            ))}
                          </select>
                        </Field>
                        <Field label="Preview decimal places">
                          <input
                            type="number"
                            min={0}
                            max={18}
                            value={draft.fx.scale}
                            onChange={(e) =>
                              edit({
                                fx: {
                                  ...draft.fx,
                                  scale: Number(e.target.value),
                                },
                              })
                            }
                          />
                        </Field>
                        <Field label="Preview rounding">
                          <select
                            value={draft.fx.rounding}
                            onChange={(e) =>
                              edit({
                                fx: {
                                  ...draft.fx,
                                  rounding: e.target.value as
                                    "HALF_EVEN" | "HALF_UP",
                                },
                              })
                            }
                          >
                            <option>HALF_EVEN</option>
                            <option>HALF_UP</option>
                          </select>
                        </Field>
                      </div>
                      {draft.intercompany.pairs.map((p, i) => (
                        <div className="s-form-grid" key={i}>
                          <Field label="Receivable / first account">
                            <input
                              value={p.account}
                              onChange={(e) =>
                                edit({
                                  intercompany: {
                                    ...draft.intercompany,
                                    pairs: draft.intercompany.pairs.map(
                                      (v, j) =>
                                        i === j
                                          ? { ...v, account: e.target.value }
                                          : v,
                                    ),
                                  },
                                })
                              }
                            />
                          </Field>
                          <Field label="Payable / reciprocal account">
                            <input
                              value={p.counterAccount}
                              onChange={(e) =>
                                edit({
                                  intercompany: {
                                    ...draft.intercompany,
                                    pairs: draft.intercompany.pairs.map(
                                      (v, j) =>
                                        i === j
                                          ? {
                                              ...v,
                                              counterAccount: e.target.value,
                                            }
                                          : v,
                                    ),
                                  },
                                })
                              }
                            />
                          </Field>
                          {button(
                            "Remove pair",
                            () =>
                              edit({
                                intercompany: {
                                  ...draft.intercompany,
                                  pairs: draft.intercompany.pairs.filter(
                                    (_, j) => j !== i,
                                  ),
                                },
                              }),
                            false,
                            true,
                          )}
                        </div>
                      ))}
                      {button(
                        "Add account pair",
                        () =>
                          edit({
                            intercompany: {
                              ...draft.intercompany,
                              pairs: [
                                ...draft.intercompany.pairs,
                                { account: "", counterAccount: "" },
                              ],
                            },
                          }),
                        false,
                        true,
                      )}
                      <div className="s-form-grid">
                        {draft.dimensions.account.map((a) => (
                          <Field key={a} label={"Rate type · " + a}>
                            <input
                              value={draft.fx.accountRateTypes[a] || ""}
                              onChange={(e) =>
                                edit({
                                  fx: {
                                    ...draft.fx,
                                    accountRateTypes: {
                                      ...draft.fx.accountRateTypes,
                                      [a]: e.target.value,
                                    },
                                  },
                                })
                              }
                            />
                          </Field>
                        ))}
                      </div>
                    </details>
                    <p className="s-muted">
                      Intercompany matching checks reciprocal balances in a
                      common currency. FX previews use your supplied rate and
                      rounding rule. Neither executes Oracle elimination,
                      historical overrides, CTA, ownership or consolidation
                      logic.
                    </p>
                  </Panel>
                  <Panel
                    title="Custom rule builder"
                    sub="Rules use exact arithmetic. Currency and period grouping are mandatory; no executable scripts are accepted."
                  >
                    <div className="s-form-grid">
                      <Field label="Rule ID">
                        <input
                          value={rule.id}
                          onChange={(e) =>
                            setRule({ ...rule, id: e.target.value })
                          }
                        />
                      </Field>
                      <Field label="Rule name">
                        <input
                          value={rule.name}
                          onChange={(e) =>
                            setRule({ ...rule, name: e.target.value })
                          }
                        />
                      </Field>
                      <Field label="Rule type">
                        <select
                          value={rule.type}
                          onChange={(e) =>
                            setRule({
                              ...rule,
                              type: e.target.value as Rule["type"],
                            })
                          }
                        >
                          <option value="sum_zero">
                            Selected amounts sum to zero
                          </option>
                          <option value="sum_equals">
                            Selected amounts equal a value
                          </option>
                          <option value="required_member">
                            Required member exists
                          </option>
                        </select>
                      </Field>
                      <Field label="Expected exact amount">
                        <input
                          value={rule.expected}
                          onChange={(e) =>
                            setRule({ ...rule, expected: e.target.value })
                          }
                        />
                      </Field>
                      <Field label="Group by, comma separated">
                        <input
                          value={rule.groupBy.join(",")}
                          onChange={(e) =>
                            setRule({
                              ...rule,
                              groupBy: e.target.value
                                .split(",")
                                .map((s) => s.trim()),
                            })
                          }
                        />
                      </Field>
                      <Field label="Filter JSON (dimension to member list)">
                        <input
                          value={ruleFilter}
                          onChange={(e) => setRuleFilter(e.target.value)}
                          placeholder={'{"account":["Cash","Equity"]}'}
                        />
                      </Field>
                      {rule.type === "required_member" && (
                        <>
                          <Field label="Required member dimension">
                            <input
                              value={rule.memberDimension}
                              onChange={(e) =>
                                setRule({
                                  ...rule,
                                  memberDimension: e.target.value,
                                })
                              }
                            />
                          </Field>
                          <Field label="Required member">
                            <input
                              value={rule.member}
                              onChange={(e) =>
                                setRule({ ...rule, member: e.target.value })
                              }
                            />
                          </Field>
                        </>
                      )}
                    </div>
                    {button(
                      "Add rule to draft",
                      () => {
                        try {
                          const next = {
                            ...rule,
                            filter: JSON.parse(ruleFilter),
                          };
                          edit({
                            rules: [
                              ...draft.rules.filter((r) => r.id !== rule.id),
                              next,
                            ],
                          });
                          setNotice(
                            "Rule added to draft. Save the rule configuration, then qualify it.",
                          );
                        } catch {
                          setError("Filter must be valid JSON.");
                        }
                      },
                      !rule.id || !rule.name,
                      true,
                    )}
                    {draft.rules.map((r) => (
                      <div className="s-row" key={r.id}>
                        <div>
                          <strong>{r.name}</strong>
                          <small>
                            {r.id} · {r.type} ·{" "}
                            {config?.ruleTests[r.id]
                              ? "Evidence recorded for saved version"
                              : "Positive and negative examples required"}
                          </small>
                        </div>
                        <button
                          className="s-link"
                          onClick={() =>
                            edit({
                              rules: draft.rules.filter((v) => v.id !== r.id),
                            })
                          }
                        >
                          Remove
                        </button>
                      </div>
                    ))}
                  </Panel>
                  <Panel
                    title="Qualify a saved custom rule"
                    sub="Supply valid source CSV examples: one must pass and one must produce a financial FAIL, not a missing-data BLOCKED result."
                  >
                    <div className="s-form-grid">
                      <Field label="Saved rule">
                        <select
                          value={testRule}
                          onChange={(e) => setTestRule(e.target.value)}
                        >
                          <option value="">Choose rule</option>
                          {config?.profile.rules.map((r) => (
                            <option key={r.id} value={r.id}>
                              {r.name}
                            </option>
                          ))}
                        </select>
                      </Field>
                      <Field label="Passing example CSV">
                        <input
                          type="file"
                          accept=".csv"
                          onChange={async (e) => {
                            try {
                              setPassCsv(
                                await readCsvFile(e.target.files?.[0]),
                              );
                            } catch (error) {
                              setPassCsv("");
                              setError((error as Error).message);
                            }
                          }}
                        />
                      </Field>
                      <Field label="Failing example CSV">
                        <input
                          type="file"
                          accept=".csv"
                          onChange={async (e) => {
                            try {
                              setFailCsv(
                                await readCsvFile(e.target.files?.[0]),
                              );
                            } catch (error) {
                              setFailCsv("");
                              setError((error as Error).message);
                            }
                          }}
                        />
                      </Field>
                    </div>
                    {button(
                      "Test both examples",
                      () =>
                        perform(
                          "test_rule",
                          { ruleId: testRule, passCsv, failCsv },
                          "Positive and negative rule evidence recorded.",
                        ),
                      !canPrepare ||
                        !testRule ||
                        !passCsv ||
                        !failCsv ||
                        Boolean(config?.approvedBy),
                    )}
                  </Panel>
                  <Panel
                    title="Required controls outside this engine"
                    sub="Record an unsupported requirement here to block release until an implemented control is available."
                  >
                    {draft.externalControls.map((c, i) => (
                      <div className="s-form-grid" key={i}>
                        <Field label="Control name">
                          <input
                            value={c.name}
                            onChange={(e) =>
                              edit({
                                externalControls: draft.externalControls.map(
                                  (v, j) =>
                                    i === j
                                      ? { ...v, name: e.target.value }
                                      : v,
                                ),
                              })
                            }
                          />
                        </Field>
                        <Field label="Reason / required evidence">
                          <input
                            value={c.reason}
                            onChange={(e) =>
                              edit({
                                externalControls: draft.externalControls.map(
                                  (v, j) =>
                                    i === j
                                      ? { ...v, reason: e.target.value }
                                      : v,
                                ),
                              })
                            }
                          />
                        </Field>
                        {button(
                          "Remove requirement",
                          () =>
                            edit({
                              externalControls: draft.externalControls.filter(
                                (_, j) => j !== i,
                              ),
                            }),
                          false,
                          true,
                        )}
                      </div>
                    ))}
                    {button(
                      "Add required control",
                      () =>
                        edit({
                          externalControls: [
                            ...draft.externalControls,
                            { name: "", reason: "" },
                          ],
                        }),
                      false,
                      true,
                    )}
                  </Panel>
                </>
              )}
              {page === "validation" && (
                <>
                  <Panel
                    title="Validate the current period"
                    sub="Checks use the saved configuration version and active evidence. Changing either requires another run."
                    action={button(
                      "Run validation",
                      () =>
                        perform(
                          "validate",
                          {},
                          "Validation finished. Review the calculated findings below.",
                        ),
                      !config || !canPrepare,
                    )}
                  >
                    <div className="s-row">
                      <span>
                        {state.scope.scenario} / {state.scope.year} /{" "}
                        {state.scope.period} · {state.scope.entities.join(", ")}
                      </span>
                      {run && <Badge value={run.status} />}
                    </div>
                    {run && (
                      <p className="s-muted">
                        Latest run {time(run.at)} · configuration{" "}
                        {short(run.configId)} · input hash{" "}
                        {short(run.inputHash)}. Release readiness is
                        recalculated separately against current files.
                      </p>
                    )}
                  </Panel>
                  {run ? (
                    <>
                      <div className="s-stats">
                        {(["PASS", "FAIL", "BLOCKED"] as const).map(
                          (status) => (
                            <div key={status} className="s-stat">
                              <Badge value={status} />
                              <strong>{run.counts[status]}</strong>
                              <small>Calculated findings</small>
                            </div>
                          ),
                        )}
                        <div className="s-stat">
                          <a href={"/api/studio/run/" + run.id}>
                            Download full validation
                          </a>
                          <small>JSON with all records and lineage</small>
                        </div>
                      </div>
                      <Panel
                        title="Validation findings"
                        sub="The screen displays up to 1,000 findings. The full downloadable report retains every finding."
                      >
                        <Findings items={run.findings} />
                      </Panel>
                      {Boolean(run.corrections.length) && (
                        <Panel title="Supported correction proposals">
                          <p>
                            {run.corrections.length} whitespace corrections can
                            be reviewed. No amount, rate or balancing adjustment
                            is inferred.
                          </p>
                          {button(
                            "Propose automatic corrections",
                            () =>
                              perform(
                                "propose_trim",
                                {},
                                "Correction proposal created. A different approver must review and apply it.",
                              ),
                            !canPrepare,
                          )}
                        </Panel>
                      )}
                      {Boolean(run.fxPreview.length) && (
                        <Panel
                          title="FX multiplication preview"
                          sub="Illustrative per-record calculation using supplied rates. Original entity currency amounts remain in the load file."
                        >
                          <div className="s-table-wrap">
                            <table>
                              <thead>
                                <tr>
                                  <th>Record</th>
                                  <th>Currency pair</th>
                                  <th>Source amount</th>
                                  <th>Rate</th>
                                  <th>Estimate</th>
                                </tr>
                              </thead>
                              <tbody>
                                {run.fxPreview.map((r, i) => (
                                  <tr key={i}>
                                    <td>{r.record_id}</td>
                                    <td>
                                      {r.from_currency} / {r.to_currency}
                                    </td>
                                    <td className="s-money">
                                      {r.source_amount}
                                    </td>
                                    <td className="s-money">{r.rate}</td>
                                    <td className="s-money">{r.estimate}</td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        </Panel>
                      )}
                    </>
                  ) : (
                    <Empty>
                      Run validation after saving configuration and uploading
                      evidence.
                    </Empty>
                  )}
                </>
              )}
              {page === "corrections" && (
                <>
                  <Panel
                    title="Correction review queue"
                    sub="All changes require a different approver. Applying a change preserves the original and makes the previous validation stale."
                  >
                    {!state.proposals.length ? (
                      <Empty>
                        No proposals yet. Run validation to identify supported
                        fixes.
                      </Empty>
                    ) : (
                      [...state.proposals].reverse().map((p) => (
                        <div className="s-proposal" key={p.id}>
                          <div className="s-row">
                            <div>
                              <strong>
                                {p.financial
                                  ? "User-proposed correction"
                                  : "Whitespace correction"}
                              </strong>
                              <small>
                                Proposed by {p.by} · {time(p.at)}
                              </small>
                            </div>
                            <Badge
                              value={
                                p.approvedBy === "WITHDRAWN"
                                  ? "Withdrawn"
                                  : p.approvedBy
                                    ? "Approved"
                                    : "Pending review"
                              }
                            />
                          </div>
                          <p>{p.reason}</p>
                          <div className="s-table-wrap">
                            <table>
                              <thead>
                                <tr>
                                  <th>Location</th>
                                  <th>Original</th>
                                  <th>Proposed</th>
                                  <th>Reason</th>
                                </tr>
                              </thead>
                              <tbody>
                                {p.changes.map((ch, i) => (
                                  <tr key={i}>
                                    <td>
                                      {
                                        state.files.find(
                                          (f) => f.id === ch.fileId,
                                        )?.name
                                      }
                                      <small>
                                        Line {ch.line} · {ch.field}
                                      </small>
                                    </td>
                                    <td>
                                      <code>{JSON.stringify(ch.before)}</code>
                                    </td>
                                    <td>
                                      <code>{JSON.stringify(ch.after)}</code>
                                    </td>
                                    <td>{ch.reason}</td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                          {!p.approvedBy && (
                            <div className="s-actions">
                              {button(
                                "Approve and apply",
                                () =>
                                  perform(
                                    "approve_correction",
                                    { proposalId: p.id },
                                    "Correction applied to a new file version. Run validation again.",
                                  ),
                                !canApprove || p.by === actor?.id,
                              )}
                              {p.by === actor?.id &&
                                button(
                                  "Withdraw proposal",
                                  () =>
                                    perform(
                                      "reject_correction",
                                      { proposalId: p.id },
                                      "Proposal withdrawn; history preserved.",
                                    ),
                                  !canPrepare,
                                  true,
                                )}
                            </div>
                          )}
                          {p.approvedBy && (
                            <small>
                              Decision: {p.approvedBy} · {time(p.approvedAt!)}
                            </small>
                          )}
                        </div>
                      ))
                    )}
                  </Panel>
                  <Panel
                    title="Propose a documented correction"
                    sub="Use only a value supported by source evidence. Financial changes must still reconcile to independent control totals."
                  >
                    <div className="s-form-grid">
                      <Field label="Active source file">
                        <select
                          value={manual.fileId}
                          onChange={(e) =>
                            setManual({ ...manual, fileId: e.target.value })
                          }
                        >
                          <option value="">Select file</option>
                          {state.files
                            .filter((f) => f.active && f.kind === "source")
                            .map((f) => (
                              <option value={f.id} key={f.id}>
                                {f.name}
                              </option>
                            ))}
                        </select>
                      </Field>
                      <Field label="CSV physical line number">
                        <input
                          type="number"
                          min={2}
                          value={manual.line}
                          onChange={(e) =>
                            setManual({ ...manual, line: e.target.value })
                          }
                        />
                      </Field>
                      <Field label="Source column name">
                        <input
                          value={manual.field}
                          onChange={(e) =>
                            setManual({ ...manual, field: e.target.value })
                          }
                        />
                      </Field>
                      <Field label="Corrected value">
                        <input
                          value={manual.after}
                          onChange={(e) =>
                            setManual({ ...manual, after: e.target.value })
                          }
                        />
                      </Field>
                    </div>
                    <Field label="Reason and source evidence reference">
                      <textarea
                        value={manual.reason}
                        onChange={(e) =>
                          setManual({ ...manual, reason: e.target.value })
                        }
                      />
                    </Field>
                    {button(
                      "Submit correction for review",
                      () =>
                        perform(
                          "propose_manual",
                          { ...manual, line: Number(manual.line) },
                          "Manual correction submitted for independent approval.",
                        ),
                      !canPrepare || !manual.fileId,
                    )}
                  </Panel>
                </>
              )}
              {page === "releases" && (
                <>
                  <Panel
                    title="Release readiness"
                    sub="A separate approver creates the final package after every gate is satisfied."
                    action={
                      <Badge
                        value={state.releaseGates.length ? "Blocked" : "Ready"}
                      />
                    }
                  >
                    {state.releaseGates.length ? (
                      <ul className="s-gates">
                        {state.releaseGates.map((r) => (
                          <li key={r}>{r}</li>
                        ))}
                      </ul>
                    ) : (
                      <div className="s-callout success">
                        All configured preparation controls passed for the
                        current evidence. The package can be released for your
                        qualified integration.
                      </div>
                    )}
                    {button(
                      "Approve and create release",
                      () =>
                        perform(
                          "release",
                          {},
                          "Immutable release created. Download the load CSV and complete evidence package below.",
                        ),
                      !canApprove || Boolean(state.releaseGates.length),
                    )}
                  </Panel>
                  <Panel
                    title="Released packages"
                    sub="CSV is the load file. ZIP includes original evidence, configuration, checks, corrections and a hash manifest."
                  >
                    {!state.releases.length ? (
                      <Empty>No release has been approved yet.</Empty>
                    ) : (
                      [...state.releases].reverse().map((r) => (
                        <div className="s-release" key={r.id}>
                          <div>
                            <h3>Release {short(r.id)}</h3>
                            <p>
                              {time(r.at)} · approved by {r.by}
                            </p>
                            <small>
                              Input SHA {r.inputHash} · {r.artifactNames.length}{" "}
                              artifacts
                            </small>
                          </div>
                          <div className="s-actions">
                            <a
                              className="s-button"
                              href={"/api/studio/release/" + r.id + "/csv"}
                            >
                              <ArrowDownToLine size={16} />
                              Load CSV
                            </a>
                            <a
                              className="s-button secondary"
                              href={"/api/studio/release/" + r.id + "/zip"}
                            >
                              Evidence ZIP
                            </a>
                          </div>
                          <details>
                            <summary>Release manifest</summary>
                            <pre>{JSON.stringify(r.manifest, null, 2)}</pre>
                          </details>
                        </div>
                      ))
                    )}
                  </Panel>
                  <div className="s-callout">
                    Load through the exact Data Exchange integration used in
                    qualification. Run Oracle translation, elimination and
                    consolidation there. Return the resulting cells to the
                    verification page; a release is not an Oracle success
                    certificate.
                  </div>
                </>
              )}
              {page === "verification" && (
                <>
                  <Panel
                    title="Verify returned FCCS data"
                    sub="Upload returned files using the exact output headers and complete dimension scope. Missing and extra cells fail; duplicate cells block."
                  >
                    <Field label="Release to compare">
                      <select
                        value={releaseId}
                        onChange={(e) => setReleaseId(e.target.value)}
                      >
                        <option value="">Choose release</option>
                        {state.releases.map((r) => (
                          <option key={r.id} value={r.id}>
                            {short(r.id)} · {time(r.at)}
                          </option>
                        ))}
                      </select>
                    </Field>
                    <div className="s-two">
                      <div className="s-subpanel">
                        <h3>Loaded input</h3>
                        <p>
                          Export the entity-input cells from FCCS and upload as
                          “FCCS returned input cells”. Compare with the approved
                          load file.
                        </p>
                        {button(
                          "Verify loaded input",
                          () =>
                            perform(
                              "verify",
                              { releaseId, kind: "loaded" },
                              "Returned input comparison completed.",
                            ),
                          !canPrepare || !releaseId,
                        )}
                      </div>
                      <div className="s-subpanel">
                        <h3>Consolidated result</h3>
                        <p>
                          Upload independently calculated expected results and
                          the actual FCCS consolidated results. A different
                          person must approve the expectation.
                        </p>
                        <Field label="Expected result approval reference">
                          <input
                            value={expectedRef}
                            onChange={(e) => setExpectedRef(e.target.value)}
                          />
                        </Field>
                        <div className="s-actions">
                          {button(
                            "Approve expected results",
                            () =>
                              perform(
                                "approve_expected",
                                { reference: expectedRef },
                                "Expected result evidence approved.",
                              ),
                            !canApprove,
                            true,
                          )}
                          {button(
                            "Verify consolidated results",
                            () =>
                              perform(
                                "verify",
                                { releaseId, kind: "consolidated" },
                                "Consolidated cell comparison completed.",
                              ),
                            !canPrepare || !releaseId,
                          )}
                        </div>
                      </div>
                    </div>
                  </Panel>
                  {!state.verifications.length ? (
                    <Empty>No returned FCCS results have been verified.</Empty>
                  ) : (
                    [...state.verifications].reverse().map((v) => (
                      <Panel
                        key={v.id}
                        title={
                          v.kind === "loaded"
                            ? "Loaded input comparison"
                            : "Consolidated result comparison"
                        }
                        sub={time(v.at) + " · release " + short(v.releaseId)}
                        action={
                          <div className="s-actions">
                            <Badge value={v.status} />
                            <a href={"/api/studio/verification/" + v.id}>
                              Full report
                            </a>
                          </div>
                        }
                      >
                        <Findings items={v.findings} />
                      </Panel>
                    ))
                  )}
                </>
              )}
              {page === "audit" && (
                <Panel
                  title="Validation history"
                  sub="Every saved run keeps its period scope, exact findings and original record lineage."
                >
                  {!state.runs.length ? (
                    <Empty>No validation runs yet.</Empty>
                  ) : (
                    <div className="s-table-wrap">
                      <table>
                        <thead>
                          <tr>
                            <th>Run / time</th>
                            <th>Scope</th>
                            <th>Result</th>
                            <th>Report</th>
                          </tr>
                        </thead>
                        <tbody>
                          {[...state.runs].reverse().map((r) => (
                            <tr key={r.id}>
                              <td>
                                {short(r.id)}
                                <small>{time(r.at)}</small>
                              </td>
                              <td>
                                {r.scope
                                  ? [
                                      r.scope.scenario,
                                      r.scope.year,
                                      r.scope.period,
                                    ].join(" / ")
                                  : "Earlier run"}
                                <small>{r.scope?.entities.join(", ")}</small>
                              </td>
                              <td>
                                <Badge value={r.status} />
                                <small>
                                  {r.counts.PASS} pass · {r.counts.FAIL} fail ·{" "}
                                  {r.counts.BLOCKED} blocked
                                </small>
                              </td>
                              <td>
                                <a href={"/api/studio/run/" + r.id}>
                                  Download full evidence
                                </a>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </Panel>
              )}
              {page === "audit" && (
                <Panel
                  title="Evidence chain"
                  sub={
                    storage +
                    " · revision " +
                    state.revision +
                    " · hash-chain integrity " +
                    (auditValid ? "valid" : "FAILED")
                  }
                  action={
                    <a className="s-button secondary" href="/api/studio/audit">
                      Download audit JSON
                    </a>
                  }
                >
                  {!state.audit.length ? (
                    <Empty>No saved actions yet.</Empty>
                  ) : (
                    <div className="s-table-wrap">
                      <table>
                        <thead>
                          <tr>
                            <th>Sequence / time</th>
                            <th>Actor</th>
                            <th>Action</th>
                            <th>Evidence</th>
                          </tr>
                        </thead>
                        <tbody>
                          {[...state.audit].reverse().map((e) => (
                            <tr key={e.seq}>
                              <td>
                                <strong>#{e.seq}</strong>
                                <small>{time(e.at)}</small>
                              </td>
                              <td>{e.actor}</td>
                              <td>{e.action.replaceAll("_", " ")}</td>
                              <td>
                                <code>SHA {short(e.hash)}</code>
                                <details>
                                  <summary>Event details</summary>
                                  <pre>{JSON.stringify(e.detail, null, 2)}</pre>
                                </details>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </Panel>
              )}
              {page === "guide" && (
                <>
                  <Panel title="Run your first synthetic close">
                    <ol className="s-steps">
                      <li>
                        <strong>Load the example.</strong> On Close overview,
                        select Load synthetic example while signed in as Demo
                        preparer. The source contains one intentional whitespace
                        error.
                      </li>
                      <li>
                        <strong>Qualify the configuration.</strong> In
                        Application setup, enter “Synthetic sample qualification
                        only” as the reference, then Qualify output format.
                        Switch to Demo approver and approve the configuration.
                      </li>
                      <li>
                        <strong>Find the error.</strong> Switch to Demo preparer
                        and Run validation. Inspect the source line and the
                        blocked coverage. Select Propose automatic corrections.
                      </li>
                      <li>
                        <strong>Approve the correction.</strong> Switch to Demo
                        approver, open Review corrections, and Approve and
                        apply. Switch back to preparer and run validation again.
                      </li>
                      <li>
                        <strong>Create a release.</strong> Switch to Demo
                        approver and open Release files. All gates should now
                        pass. Approve and create release, then download the CSV
                        and ZIP.
                      </li>
                      <li>
                        <strong>Prove cent-level detection.</strong> Download
                        Sample files. As preparer, upload returned-match.csv as
                        FCCS returned input cells and verify the release. Repeat
                        with returned-cent-error.csv: the comparison must fail
                        by exactly 0.01.
                      </li>
                    </ol>
                  </Panel>
                  <Panel title="What you need for real data">
                    <ul className="s-steps">
                      <li>
                        Application dimensions and exact member lists, entity
                        base currencies, input POVs and any custom dimensions.
                      </li>
                      <li>
                        Approved source-to-FCCS member mappings, column
                        mappings, sign conventions, and integration output
                        headers / delimiter / load behavior.
                      </li>
                      <li>
                        Period source records with stable source_id and
                        record_id; journal_id when journal checking is enabled.
                      </li>
                      <li>
                        Independent row counts, signed totals and absolute
                        totals by source/entity/currency. Include every expected
                        source and entity.
                      </li>
                      <li>
                        Approved period rates by scenario/year/period/currency
                        pair/rate type, and reciprocal account pairs for
                        intercompany matching.
                      </li>
                      <li>
                        An approved historical source file and its accepted
                        target, plus the Oracle job reference. Custom rules need
                        passing and failing examples.
                      </li>
                      <li>
                        After Oracle processing: actual returned input and
                        consolidated cells, and independently approved expected
                        consolidated results.
                      </li>
                    </ul>
                  </Panel>
                  <Panel title="How the checks work">
                    <p>
                      All financial amounts use exact base-10 arithmetic. There
                      is no tolerance that conceals a one-cent difference. Rate
                      preview rounding is explicit and never changes the input
                      load file.
                    </p>
                    <p>
                      Automatic proposals cover unambiguous whitespace removal.
                      The app does not invent rates, balancing entries,
                      intercompany partners, ownership or financial amounts. You
                      can propose a documented value, have it independently
                      approved, and validate the new version.
                    </p>
                    <p>
                      Passing preparation checks proves those defined controls
                      passed for the saved evidence. Oracle-specific
                      calculations, valid intersections, locked periods,
                      security, historical rates, CTA, ownership and custom
                      consolidation rules require actual application information
                      and returned results. Record unsupported required controls
                      to block release.
                    </p>
                  </Panel>
                  <Panel title="Hosting and privacy">
                    <p>
                      This build runs in one Node.js application. Docker, Python
                      and Oracle connectivity are not required. Use the included
                      Hostinger guide to select apps/web as the repository root.
                    </p>
                    <p>
                      Demo mode isolates browser workspaces but allows role
                      switching and can use temporary disk storage. It is for
                      synthetic data. Production requires HTTPS, PostgreSQL, a
                      session secret and separate user accounts. This is an
                      organisation workspace: authorized users can view its
                      evidence. Do not use it to mix mutually restricted
                      entities or clients.
                    </p>
                    <p>
                      Back up the database and restrict hosting administrator
                      access. The workbench stores files you upload; lack of
                      Oracle connectivity does not mean data stays on your own
                      computer.
                    </p>
                  </Panel>
                </>
              )}
            </>
          )}
          <footer className="s-footer">
            <span>FCCS File Workbench · exact decimal controls</span>
            <span>
              Prepare → approve → load in Oracle → verify returned results
            </span>
          </footer>
        </main>
      </div>
    </div>
  );
}
