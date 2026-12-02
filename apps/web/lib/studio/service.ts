import { randomUUID } from "node:crypto";
import { z } from "zod";
import { csv, parseCsv, safeReportCell } from "./csv.ts";
import { add, dec, fmt } from "./decimal.ts";
import {
  compareOutput,
  ENGINE_VERSION,
  evaluateRule,
  hash,
  inputHash,
  makeOutput,
  prepare,
  validate,
} from "./engine.ts";
import { AppError } from "./model.ts";
import type { Actor, Config, Workspace } from "./model.ts";
import { fileKindSchema, profileSchema, scopeSchema } from "./schema.ts";
import type { Correction, FileEvidence, Finding } from "./schema.ts";
import { requireRole } from "./auth.ts";
import { production, transact } from "./store.ts";
import { sampleFiles, sampleProfile } from "./samples.ts";
import { inspectSources } from "./intake.ts";
import { runAutomatically } from "./automatic.ts";
const text = z
  .string()
  .min(1)
  .max(2 * 1024 * 1024);
const reference = z
  .string()
  .trim()
  .min(20, "Give a traceable reference with at least 20 characters")
  .max(2000);
const at = () => new Date().toISOString();
export function activeConfig(state: Workspace): Config {
  const c = state.configs.find((c) => c.id === state.activeConfigId);
  if (!c) throw new AppError("Save an application configuration first.");
  return c;
}
function oneFile(state: Workspace, kind: FileEvidence["kind"]) {
  const files = state.files.filter((f) => f.active && f.kind === kind);
  if (files.length !== 1)
    throw new AppError(
      "Upload exactly one active " + kind.replaceAll("_", " ") + " file.",
    );
  return files[0];
}
function evidence(
  state: Workspace,
  actor: Actor,
  kind: FileEvidence["kind"],
  name: string,
  content: string,
  parentId?: string,
): FileEvidence {
  if (Buffer.byteLength(content) > 2 * 1024 * 1024)
    throw new AppError("File exceeds the 2 MB limit.");
  const filename = name.replace(/[^a-zA-Z0-9 ._-]/g, "_").slice(0, 120);
  if (!filename || !filename.toLowerCase().endsWith(".csv"))
    throw new AppError("Upload a CSV file.");
  // Invalid CSV remains reviewable by the validator; uploaded bytes are never rewritten.
  for (const f of state.files)
    if (
      f.active &&
      f.kind === kind &&
      (kind !== "source" || f.name === filename)
    )
      f.active = false;
  const file: FileEvidence = {
    id: randomUUID(),
    kind,
    name: filename,
    content,
    hash: hash(content),
    uploadedBy: actor.id,
    at: at(),
    active: true,
    ...(parentId ? { parentId } : {}),
  };
  state.files.push(file);
  return file;
}
export function gates(state: Workspace): string[] {
  const reasons: string[] = [],
    c = state.configs.find((c) => c.id === state.activeConfigId),
    run = state.runs.at(-1);
  if (!c) return ["Application configuration is missing."];
  if (state.automation?.enabled && !state.automation.runId)
    reasons.push(state.automation.message);
  if (!c.approvedBy) reasons.push("Configuration needs independent approval.");
  if (!c.qualification)
    reasons.push(
      "Output format needs qualification against an accepted target file.",
    );
  for (const r of c.profile.rules)
    if (!c.ruleTests[r.id])
      reasons.push(
        "Custom rule needs positive and negative evidence: " + r.name,
      );
  if (
    !run ||
    run.configId !== c.id ||
    run.inputHash !== inputHash(c.profile, state.scope, state.files)
  )
    reasons.push(
      "Run validation using the current configuration, scope and files.",
    );
  else if (run.status !== "PASS")
    reasons.push(
      "Resolve every FAIL and BLOCKED finding, then validate again.",
    );
  if (
    state.proposals.some(
      (p) =>
        !p.approvedBy &&
        p.changes.some((ch) =>
          state.files.some((f) => f.id === ch.fileId && f.active),
        ),
    )
  )
    reasons.push("A correction proposal is awaiting review.");
  return reasons;
}
export function publicState(state: Workspace) {
  const run = state.runs.at(-1);
  const config = state.configs.find((c) => c.id === state.activeConfigId);
  const inspection = inspectSources(state.files, config?.profile);
  return {
    ...state,
    inspection: { ...inspection, findings: inspection.findings.slice(0, 1000) },
    configs: state.configs.map((c) => ({
      ...c,
      ruleTests: Object.fromEntries(
        Object.entries(c.ruleTests).map(([k, t]) => [
          k,
          { ...t, passCsv: undefined, failCsv: undefined },
        ]),
      ),
    })),
    files: state.files.map(({ content, ...f }) => ({
      ...f,
      bytes: Buffer.byteLength(content),
    })),
    runs: state.runs.map((r) => ({
      ...r,
      rows: undefined,
      output: undefined,
      fxPreview: r.id === run?.id ? r.fxPreview.slice(0, 100) : [],
      findings: r.id === run?.id ? r.findings.slice(0, 1000) : [],
    })),
    releases: state.releases.map(({ output, artifacts, ...r }) => ({
      ...r,
      artifactNames: Object.keys(artifacts),
      outputBytes: Buffer.byteLength(output),
    })),
    verifications: state.verifications.map((v) => ({
      ...v,
      findings: v.findings.slice(0, 1000),
    })),
    releaseGates: gates(state),
  };
}
export async function act(
  workspace: string,
  actor: Actor,
  action: string,
  body: Record<string, unknown>,
  revision: number,
) {
  if (!Number.isSafeInteger(revision) || revision < 0)
    throw new AppError("Provide the current workspace revision.");
  const approvalActions = [
    "approve_config",
    "approve_correction",
    "release",
    "approve_expected",
  ];
  requireRole(actor, approvalActions.includes(action) ? "approve" : "prepare");
  return transact(workspace, actor, action, revision, (state) => {
    let result: unknown = { ok: true };
    const detail: Record<string, unknown> = {};
    if (action === "automate") {
      const incoming = z
        .array(
          z
            .object({
              kind: z.enum(["source", "coverage", "rates"]),
              name: z.string().min(1).max(120),
              content: text,
            })
            .strict(),
        )
        .max(20)
        .parse(body.files || []);
      if (state.files.length + incoming.length > 150)
        throw new AppError(
          "This batch exceeds the 150 evidence versions per workspace.",
        );
      const names = new Set<string>();
      for (const file of incoming) {
        const identity =
          file.kind === "source"
            ? file.kind + ":" + file.name.replace(/[^a-zA-Z0-9 ._-]/g, "_")
            : file.kind;
        if (names.has(identity))
          throw new AppError(
            "A batch must use different source filenames and at most one control totals or rate file.",
          );
        names.add(identity);
      }
      detail.files = incoming.map((file) => {
        const saved = evidence(
          state,
          actor,
          file.kind,
          file.name,
          file.content,
        );
        return { id: saved.id, kind: saved.kind, hash: saved.hash };
      });
      runAutomatically(state);
      detail.automation = state.automation;
    } else if (action === "save_config") {
      const profile = profileSchema.parse(body.profile);
      if (state.configs.length >= 50)
        throw new AppError("Maximum 50 configuration versions per workspace.");
      const c: Config = {
        id: randomUUID(),
        version: state.configs.length + 1,
        profile,
        hash: hash(profile),
        createdBy: actor.id,
        at: at(),
        ruleTests: {},
      };
      state.configs.push(c);
      state.activeConfigId = c.id;
      detail.configId = c.id;
      detail.hash = c.hash;
    } else if (action === "set_scope") {
      state.scope = scopeSchema.parse(body.scope);
      detail.scope = state.scope;
    } else if (action === "upload") {
      const file = evidence(
        state,
        actor,
        fileKindSchema.parse(body.kind),
        z.string().max(120).parse(body.name),
        text.parse(body.content),
      );
      detail.fileId = file.id;
      detail.hash = file.hash;
      detail.kind = file.kind;
    } else if (action === "deactivate") {
      const file = state.files.find((f) => f.id === body.fileId && f.active);
      if (!file) throw new AppError("Active file not found.");
      file.active = false;
      detail.fileId = file.id;
    } else if (action === "qualify") {
      const c = activeConfig(state);
      if (c.approvedBy)
        throw new AppError(
          "Approved configuration is immutable. Save a new version to requalify it.",
        );
      const source = oneFile(state, "golden_source"),
        target = oneFile(state, "golden_target");
      const notes = reference.parse(body.reference),
        errors: Finding[] = [];
      const prepared = prepare(c.profile, [source], (f) =>
        errors.push({ ...f, id: String(errors.length + 1) }),
      );
      if (!prepared.rows.length || errors.some((f) => f.status !== "PASS"))
        throw new AppError(
          "Golden source has invalid records: " +
            (errors[0]?.message || "empty source"),
        );
      const output = makeOutput(c.profile, prepared.rows),
        check = compareOutput(c.profile, target.content, output);
      if (check.status !== "PASS")
        throw new AppError(
          "Golden target differs from mapped source: " +
            check.findings.find((f) => f.status !== "PASS")?.message,
        );
      const table = parseCsv(output, c.profile.export.delimiter),
        amountHeader = c.profile.export.columns.find(
          (c) => c.field === "amount",
        )!.header;
      table.rows[0][amountHeader] = fmt(
        add(dec(table.rows[0][amountHeader]), dec("0.01")),
      );
      const negative = compareOutput(
        c.profile,
        target.content,
        csv(table.headers, table.rows, c.profile.export.delimiter),
      );
      if (negative.status !== "FAIL")
        throw new AppError(
          "Negative cent-difference qualification did not fail.",
        );
      c.qualification = {
        by: actor.id,
        at: at(),
        sourceHash: source.hash,
        targetHash: target.hash,
        reference: notes,
        negativeTest: true,
      };
      detail.configId = c.id;
      detail.qualification = c.qualification;
    } else if (action === "test_rule") {
      const c = activeConfig(state);
      if (c.approvedBy)
        throw new AppError(
          "Save a new configuration version before changing rule qualification.",
        );
      const rule = c.profile.rules.find((r) => r.id === body.ruleId);
      if (!rule) throw new AppError("Rule not found.");
      const passCsv = text.parse(body.passCsv),
        failCsv = text.parse(body.failCsv);
      const results = [passCsv, failCsv].map((content, index) => {
        const errors: Finding[] = [],
          findings: Finding[] = [];
        const f = {
          id: String(index),
          content,
          name: "rule-case.csv",
          hash: hash(content),
          kind: "source" as const,
          uploadedBy: actor.id,
          at: at(),
          active: true,
        };
        const { rows } = prepare(c.profile, [f], (finding) =>
          errors.push({ ...finding, id: "" }),
        );
        if (errors.length || !rows.length)
          throw new AppError("Rule example contains invalid source records.");
        evaluateRule(rule, rows, (finding) =>
          findings.push({ ...finding, id: "" }),
        );
        return findings;
      });
      if (
        results[0].some((f) => f.status !== "PASS") ||
        !results[1].some((f) => f.status === "FAIL") ||
        results[1].some((f) => f.status === "BLOCKED")
      )
        throw new AppError(
          "Positive example must PASS; negative example must FAIL with valid records, not BLOCKED.",
        );
      c.ruleTests[rule.id] = {
        by: actor.id,
        at: at(),
        passCsv,
        failCsv,
        hash: hash({ passCsv, failCsv }),
      };
      detail.ruleId = rule.id;
    } else if (action === "approve_config") {
      const c = activeConfig(state);
      if (c.approvedBy)
        throw new AppError("Configuration is already approved.");
      if (
        c.createdBy === actor.id ||
        c.qualification?.by === actor.id ||
        Object.values(c.ruleTests).some((t) => t.by === actor.id)
      )
        throw new AppError(
          "The approver must be different from the configuration author and qualifier.",
          403,
        );
      if (!c.qualification || c.profile.rules.some((r) => !c.ruleTests[r.id]))
        throw new AppError(
          "Complete output and custom rule qualification before approval.",
        );
      c.approvedBy = actor.id;
      c.approvedAt = at();
      detail.configId = c.id;
    } else if (action === "validate") {
      const c = activeConfig(state),
        run = validate(c.profile, state.scope, state.files, c.id);
      state.runs.push(run);
      detail.runId = run.id;
      detail.status = run.status;
      detail.inputHash = run.inputHash;
    } else if (action === "propose_trim") {
      const c = activeConfig(state),
        run = state.runs.at(-1);
      if (
        !run ||
        run.configId !== c.id ||
        run.inputHash !== inputHash(c.profile, state.scope, state.files)
      )
        throw new AppError(
          "Run current validation before proposing corrections.",
        );
      if (!run.corrections.length)
        throw new AppError(
          "No supported automatic corrections were identified.",
        );
      if (
        state.proposals.some(
          (p) =>
            !p.approvedBy &&
            p.changes.some((ch) =>
              run.corrections.some((r) => r.fileId === ch.fileId),
            ),
        )
      )
        throw new AppError(
          "A correction proposal already exists for these files.",
        );
      const proposal = {
        id: randomUUID(),
        at: at(),
        by: actor.id,
        changes: run.corrections,
        reason: "Explicit approval of proposed whitespace removal.",
        financial: false,
      };
      state.proposals.push(proposal);
      detail.proposalId = proposal.id;
    } else if (action === "propose_manual") {
      const req = z
        .object({
          fileId: z.string(),
          line: z.number().int().min(2),
          field: z.string(),
          after: z.string().max(200),
          reason: reference,
        })
        .parse(body);
      const file = state.files.find(
        (f) => f.id === req.fileId && f.active && f.kind === "source",
      );
      if (!file) throw new AppError("Active source file not found.");
      const table = parseCsv(file.content),
        index = table.lines.indexOf(req.line);
      if (index < 0 || !table.headers.includes(req.field))
        throw new AppError("CSV row or field not found.");
      const before = table.rows[index][req.field];
      if (before === req.after)
        throw new AppError("The proposed value is unchanged.");
      const change: Correction = {
        fileId: file.id,
        line: req.line,
        field: req.field,
        before,
        after: req.after,
        reason: req.reason,
      };
      const proposal = {
        id: randomUUID(),
        at: at(),
        by: actor.id,
        changes: [change],
        reason: req.reason,
        financial: true,
      };
      state.proposals.push(proposal);
      detail.proposalId = proposal.id;
    } else if (action === "approve_correction") {
      const p = state.proposals.find((p) => p.id === body.proposalId);
      if (!p || p.approvedBy) throw new AppError("Pending proposal not found.");
      if (p.by === actor.id)
        throw new AppError("A different person must approve corrections.", 403);
      const resultFileIds: string[] = [];
      for (const id of new Set(p.changes.map((ch) => ch.fileId))) {
        const file = state.files.find(
          (f) => f.id === id && f.active && f.kind === "source",
        );
        if (!file)
          throw new AppError(
            "Correction is stale because the source file changed.",
          );
        const table = parseCsv(file.content);
        for (const ch of p.changes.filter((ch) => ch.fileId === id)) {
          const index = table.lines.indexOf(ch.line);
          if (index < 0 || table.rows[index][ch.field] !== ch.before)
            throw new AppError(
              "Original value no longer matches the proposal.",
            );
          table.rows[index][ch.field] = ch.after;
        }
        const next = evidence(
          state,
          actor,
          "source",
          file.name,
          csv(table.headers, table.rows),
          file.id,
        );
        resultFileIds.push(next.id);
      }
      p.approvedBy = actor.id;
      p.approvedAt = at();
      p.resultFileIds = resultFileIds;
      detail.proposalId = p.id;
      detail.resultFileIds = resultFileIds;
    } else if (action === "reject_correction") {
      // Preparers withdraw their own pending requests; existing audit evidence is retained.
      const p = state.proposals.find((p) => p.id === body.proposalId);
      if (!p || p.approvedBy || p.by !== actor.id)
        throw new AppError(
          "Only the proposer may withdraw a pending proposal.",
        );
      p.approvedBy = "WITHDRAWN";
      p.approvedAt = at();
      detail.proposalId = p.id;
    } else if (action === "release") {
      const blocked = gates(state);
      if (blocked.length) throw new AppError(blocked.join(" "), 409);
      const c = activeConfig(state),
        run = state.runs.at(-1)!;
      if (
        state.files.some(
          (f) =>
            f.active &&
            ["source", "coverage", "rates"].includes(f.kind) &&
            f.uploadedBy === actor.id &&
            !f.parentId,
        )
      )
        throw new AppError(
          "Release approver must be different from the original evidence uploader.",
          403,
        );
      const existing = state.releases.find(
        (r) => r.inputHash === run.inputHash && r.configId === c.id,
      );
      if (existing) {
        result = { releaseId: existing.id, reused: true };
        detail.releaseId = existing.id;
      } else {
        const id = randomUUID(),
          timestamp = at(),
          artifacts: Record<string, string> = {
            "fccs-load.csv": run.output,
            "profile.json": JSON.stringify(c, null, 2),
            "validation.json": JSON.stringify(run, null, 2),
            "corrections.json": JSON.stringify(state.proposals, null, 2),
            "audit.json": JSON.stringify(state.audit, null, 2),
          };
        for (const file of state.files.filter(
          (f) =>
            f.active ||
            state.proposals.some((p) =>
              p.changes.some((ch) => ch.fileId === f.id),
            ),
        ))
          artifacts["evidence/" + file.id + "-" + file.name] = file.content;
        if (run.fxPreview.length)
          artifacts["fx-preview.csv"] = csv(
            Object.keys(run.fxPreview[0]),
            run.fxPreview.map((row) =>
              Object.fromEntries(
                Object.entries(row).map(([key, value]) => [
                  key,
                  safeReportCell(value),
                ]),
              ),
            ),
          );
        const manifest = {
          releaseId: id,
          createdAt: timestamp,
          approvedBy: actor.id,
          engine: ENGINE_VERSION,
          configId: c.id,
          configHash: c.hash,
          runId: run.id,
          inputHash: run.inputHash,
          scope: state.scope,
          loadMode: c.profile.export.loadMode,
          qualification: c.qualification,
          excludedChecks: c.profile.exclusions,
          guarantee:
            "All configured pre-load checks passed for the hashed evidence. Oracle load, translation, elimination, consolidation and completeness of external configuration remain unverified until independently evidenced.",
          files: Object.fromEntries(
            Object.entries(artifacts).map(([name, content]) => [
              name,
              hash(content),
            ]),
          ),
        };
        artifacts["manifest.json"] = JSON.stringify(manifest, null, 2);
        artifacts["READ-ME-FIRST.txt"] =
          "Use your qualified Data Exchange integration and approved " +
          c.profile.export.loadMode +
          " behavior. Import only fccs-load.csv; evidence and preview files are not FCCS loads. This release does not execute Oracle calculations. Export FCCS loaded cells at the exact same POV and upload as returned input. For consolidated results upload independently approved expected-result and returned-result files. Protect this archive: it contains financial source evidence.\r\n";
        state.releases.push({
          id,
          at: timestamp,
          by: actor.id,
          configId: c.id,
          runId: run.id,
          inputHash: run.inputHash,
          output: run.output,
          manifest,
          artifacts,
        });
        detail.releaseId = id;
        detail.outputHash = hash(run.output);
        result = { releaseId: id };
      }
    } else if (action === "approve_expected") {
      const file = oneFile(state, "expected_result");
      if (file.uploadedBy === actor.id)
        throw new AppError(
          "A different person must approve the expected consolidated result.",
          403,
        );
      state.expectedApprovals[file.id] = {
        by: actor.id,
        reference: reference.parse(body.reference),
      };
      detail.fileId = file.id;
      detail.hash = file.hash;
    } else if (action === "verify" || action === "verify_upload") {
      const release = state.releases.find((r) => r.id === body.releaseId);
      if (!release) throw new AppError("Choose a release to verify.");
      const c = state.configs.find((c) => c.id === release.configId)!;
      if (action === "verify_upload") {
        if (body.kind !== "loaded")
          throw new AppError(
            "Automatic return upload verifies loaded input cells. Consolidated results require approved expectations.",
          );
        const uploaded = evidence(
          state,
          actor,
          "returned",
          z.string().min(1).max(120).parse(body.name),
          text.parse(body.content),
        );
        detail.fileId = uploaded.id;
        detail.hash = uploaded.hash;
      }
      const kind = z.enum(["loaded", "consolidated"]).parse(body.kind),
        actual = oneFile(
          state,
          kind === "loaded" ? "returned" : "returned_result",
        );
      const expected =
        kind === "consolidated" ? oneFile(state, "expected_result") : undefined;
      if (expected && !state.expectedApprovals[expected.id])
        throw new AppError(
          "Expected consolidated results require independent approval first.",
        );
      const checked = compareOutput(
        c.profile,
        expected?.content || release.output,
        actual.content,
      );
      const verification = {
        id: randomUUID(),
        releaseId: release.id,
        kind,
        at: at(),
        by: actor.id,
        status: checked.status,
        findings: checked.findings,
        actualId: actual.id,
        ...(expected
          ? {
              expectedId: expected.id,
              expectedApproval: state.expectedApprovals[expected.id],
            }
          : {}),
      };
      state.verifications.push(verification);
      detail.verificationId = verification.id;
      detail.status = verification.status;
      detail.actualHash = actual.hash;
    } else if (action === "seed_demo") {
      if (production())
        throw new AppError(
          "Synthetic demo setup is disabled in production.",
          403,
        );
      if (state.configs.length || state.files.length)
        throw new AppError(
          "Demo setup is only available in an empty workspace.",
        );
      const profile = profileSchema.parse(sampleProfile()),
        files = sampleFiles();
      const c: Config = {
        id: randomUUID(),
        version: 1,
        profile,
        hash: hash(profile),
        createdBy: actor.id,
        at: at(),
        ruleTests: {},
      };
      state.configs.push(c);
      state.activeConfigId = c.id;
      state.scope.entities = ["US01", "US02"];
      for (const [kind, filename] of [
        ["source", "source-with-error.csv"],
        ["coverage", "coverage.csv"],
        ["rates", "rates.csv"],
        ["golden_source", "golden-source.csv"],
        ["golden_target", "golden-target.csv"],
      ] as const)
        evidence(state, actor, kind, filename, files[filename]);
      detail.synthetic = true;
    } else throw new AppError("Unknown action", 404);
    if (
      state.automation?.enabled &&
      [
        "upload",
        "deactivate",
        "save_config",
        "set_scope",
        "approve_correction",
      ].includes(action)
    ) {
      runAutomatically(state, action !== "set_scope");
      detail.automation = state.automation;
    }
    return { result, detail };
  });
}
