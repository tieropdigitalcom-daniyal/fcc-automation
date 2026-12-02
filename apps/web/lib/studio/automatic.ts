import { parseCsv } from "./csv.ts";
import { inputHash, validate } from "./engine.ts";
import { inspectSources } from "./intake.ts";
import type { Workspace } from "./model.ts";

/** Run after one atomic upload batch or approved correction. No implicit approvals or financial fixes. */
export function runAutomatically(state: Workspace, detectScope = true) {
  const config = state.configs.find((c) => c.id === state.activeConfigId);
  const inspection = inspectSources(state.files, config?.profile);
  state.automation = {
    enabled: true,
    at: new Date().toISOString(),
    status: "BLOCKED",
    message:
      "File checks are complete. Import your application's profile once to check FCCS members, balances, rates and output layout. Custom rules are optional.",
  };
  if (!config) return;
  if (detectScope) {
    if (inspection.periods.length !== 1) {
      state.automation.message =
        inspection.periods.length > 1
          ? "Multiple periods were detected. File checks cover every uploaded row. For a load release, keep one scenario/year/period active with its own control totals and rates."
          : "The close period could not be read. Resolve the scenario, year, period and entity column findings.";
      return;
    }
    const detected = structuredClone(inspection.periods[0]);
    // Expectations come from independent control totals, never from just the observed source rows.
    // Missing/invalid coverage remains BLOCKED in validate().
    const coverage = state.files.filter(
      (f) => f.active && f.kind === "coverage",
    );
    if (coverage.length === 1) {
      try {
        const entities = [
          ...new Set(parseCsv(coverage[0].content).rows.map((r) => r.entity)),
        ];
        if (entities.length && entities.every((e) => e && e === e.trim()))
          detected.entities = entities.sort();
      } catch {
        /* The validator reports the precise coverage error. */
      }
    }
    state.scope = detected;
  }
  const fingerprint = inputHash(config.profile, state.scope, state.files);
  let run = state.runs.at(-1);
  if (!run || run.configId !== config.id || run.inputHash !== fingerprint) {
    run = validate(config.profile, state.scope, state.files, config.id);
    state.runs.push(run);
  }
  state.automation = {
    enabled: true,
    at: new Date().toISOString(),
    status: run.status,
    runId: run.id,
    message:
      run.status === "PASS"
        ? "All configured file checks passed. Review the release requirements below before downloading the load file. Oracle processing has not been verified."
        : "Automatic validation finished. Resolve the listed errors or supply the missing reference files; checks rerun when evidence changes.",
  };
}
