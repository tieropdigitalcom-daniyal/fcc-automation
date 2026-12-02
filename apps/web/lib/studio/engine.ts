import { createHash, randomUUID } from "node:crypto";
import { abs, add, dec, eq, fmt, mul, round, sub, zero } from "./decimal.ts";
import { csv, parseCsv } from "./csv.ts";
import type {
  Cell,
  Correction,
  FileEvidence,
  Finding,
  PreparedRow,
  Profile,
  Rule,
  Scope,
  Validation,
} from "./schema.ts";
export const ENGINE_VERSION = "file-workbench-1.1.0";
export function stable(value: unknown): string {
  if (Array.isArray(value)) return "[" + value.map(stable).join(",") + "]";
  if (value !== null && typeof value === "object")
    return (
      "{" +
      Object.entries(value)
        .filter(([, v]) => v !== undefined)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([k, v]) => JSON.stringify(k) + ":" + stable(v))
        .join(",") +
      "}"
    );
  return JSON.stringify(value);
}
export const hash = (value: unknown): string =>
  createHash("sha256")
    .update(typeof value === "string" ? value : stable(value))
    .digest("hex");
export function inputHash(
  profile: Profile,
  scope: Scope,
  files: FileEvidence[],
): string {
  return hash({
    engine: ENGINE_VERSION,
    profile,
    scope,
    files: files
      .filter(
        (f) => f.active && ["source", "coverage", "rates"].includes(f.kind),
      )
      .map((f) => ({ id: f.id, kind: f.kind, hash: f.hash }))
      .sort((a, b) => a.id.localeCompare(b.id)),
  });
}
const keyOf = (v: Cell, dimensions: string[]) =>
  JSON.stringify(dimensions.map((d) => v[d] ?? ""));
function groups(
  rows: PreparedRow[],
  dimensions: string[],
): Map<string, PreparedRow[]> {
  const out = new Map<string, PreparedRow[]>();
  for (const r of rows) {
    const k = keyOf(r.values, dimensions);
    const group = out.get(k);
    if (group) group.push(r);
    else out.set(k, [r]);
  }
  return out;
}
function sum(rows: PreparedRow[]) {
  return rows.reduce((a, r) => add(a, dec(r.values.amount)), zero());
}
function summarize(findings: Finding[]) {
  const counts = { PASS: 0, FAIL: 0, BLOCKED: 0 };
  findings.forEach((f) => counts[f.status]++);
  return {
    counts,
    status: counts.BLOCKED
      ? ("BLOCKED" as const)
      : counts.FAIL
        ? ("FAIL" as const)
        : ("PASS" as const),
  };
}
type AddFinding = (f: Omit<Finding, "id">) => void;
export function prepare(
  profile: Profile,
  files: FileEvidence[],
  addFinding: AddFinding,
): { rows: PreparedRow[]; corrections: Correction[] } {
  const rows: PreparedRow[] = [],
    corrections: Correction[] = [],
    ids = new Set<string>();
  for (const file of files) {
    let table;
    try {
      table = parseCsv(file.content);
    } catch (e) {
      addFinding({
        check: "CSV structure",
        status: "BLOCKED",
        file: file.name,
        message: String((e as Error).message),
      });
      continue;
    }
    if (!table.rows.length)
      addFinding({
        check: "Source records",
        status: "BLOCKED",
        file: file.name,
        message: "The source file contains no records.",
      });
    table.rows.forEach((raw, index) => {
      const line = table.lines[index],
        values: Cell = {};
      let valid = true;
      const issue = (field: string, message: string, actual?: string) => {
        valid = false;
        addFinding({
          check: "Source records",
          status: "FAIL",
          file: file.name,
          line,
          field,
          message,
          actual,
        });
      };
      for (const d of [
        ...Object.keys(profile.dimensions),
        "source_id",
        "record_id",
        "journal_id",
        "amount",
      ]) {
        const column = profile.sourceColumns[d] || d;
        let value = raw[column] ?? profile.defaults[d] ?? "";
        if (/[\u0000-\u001f\u007f]/.test(value))
          issue(
            column,
            "Control characters are not allowed in dimensions, identifiers or amounts.",
            value,
          );
        if (value !== value.trim()) {
          issue(column, "Whitespace requires an approved correction.", value);
          corrections.push({
            fileId: file.id,
            line,
            field: column,
            before: value,
            after: value.trim(),
            reason:
              "Remove leading or trailing whitespace; no financial value is inferred.",
          });
        }
        if (profile.mappings[d] && Object.hasOwn(profile.mappings[d], value))
          value = profile.mappings[d][value];
        values[d] = value;
        if (profile.dimensions[d] && !profile.dimensions[d].includes(value))
          issue(column, "Unknown or missing member for " + d, value);
        if (
          ["record_id", "source_id"].includes(d) &&
          (!value || value.length > 120 || /[\u0000-\u001f]/.test(value))
        )
          issue(
            column,
            d + " must be present and at most 120 characters.",
            value,
          );
      }
      try {
        values.amount = fmt(
          mul(dec(values.amount), dec(profile.signs[values.account] || "1")),
        );
      } catch (e) {
        issue(
          profile.sourceColumns.amount || "amount",
          (e as Error).message,
          values.amount,
        );
      }
      const recordKey = JSON.stringify([values.source_id, values.record_id]);
      if (ids.has(recordKey))
        issue(
          "record_id",
          "Duplicate source_id / record_id. Records are never silently removed.",
          values.record_id,
        );
      ids.add(recordKey);
      if (
        values.currency &&
        profile.entityCurrencies[values.entity] &&
        values.currency !== profile.entityCurrencies[values.entity]
      )
        issue(
          "currency",
          "Input must be in the configured entity base currency.",
          values.currency,
        );
      if (valid)
        rows.push({ values, raw, fileId: file.id, fileName: file.name, line });
    });
  }
  if (rows.length > 10000) {
    addFinding({
      check: "Workload limit",
      status: "BLOCKED",
      message:
        "This release supports at most 10,000 source records per workspace validation.",
    });
    return { rows: [], corrections };
  }
  return { rows, corrections };
}
export function evaluateRule(
  rule: Rule,
  rows: PreparedRow[],
  addFinding: AddFinding,
) {
  const universe = rows.filter((r) =>
    Object.entries(rule.filter).every(
      ([d, members]) =>
        !rule.groupBy.includes(d) || members.includes(r.values[d]),
    ),
  );
  if (!universe.length) {
    addFinding({
      check: rule.name,
      status: "BLOCKED",
      message:
        "No records matched this mandatory rule. A rule cannot pass without evidence.",
    });
    return;
  }
  for (const scopeRows of groups(universe, rule.groupBy).values()) {
    const pov = Object.fromEntries(
      rule.groupBy.map((d) => [d, scopeRows[0].values[d]]),
    );
    const group = scopeRows.filter((r) =>
      Object.entries(rule.filter).every(([d, members]) =>
        members.includes(r.values[d]),
      ),
    );
    if (!group.length && rule.type !== "required_member") {
      addFinding({
        check: rule.name,
        status: "BLOCKED",
        message: "No selected records in this required group.",
        pov,
      });
      continue;
    }
    if (rule.type === "required_member") {
      const present = group.some(
        (r) => r.values[rule.memberDimension] === rule.member,
      );
      addFinding({
        check: rule.name,
        status: present ? "PASS" : "FAIL",
        message: present
          ? "Required member is present."
          : "Required member is missing: " + rule.member,
        pov,
      });
    } else {
      const actual = sum(group),
        expected = dec(rule.type === "sum_zero" ? "0" : rule.expected);
      addFinding({
        check: rule.name,
        status: eq(actual, expected) ? "PASS" : "FAIL",
        message: "Exact sum for the selected group.",
        actual: fmt(actual),
        expected: fmt(expected),
        difference: fmt(sub(actual, expected)),
        pov,
      });
    }
  }
}
export function makeOutput(profile: Profile, rows: PreparedRow[]): string {
  // Aggregate only identical full intersections, retaining every contributing record in the run.
  const fields = profile.export.columns
    .map((c) => c.field)
    .filter((f) => f !== "amount");
  const output = [...groups(rows, fields).entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([, group]) => {
      const values: Cell = { ...group[0].values, amount: fmt(sum(group)) };
      dec(values.amount); // Reject a sum that exceeds the supported input precision.
      return Object.fromEntries(
        profile.export.columns.map((c) => [c.header, values[c.field]]),
      );
    });
  return csv(
    profile.export.columns.map((c) => c.header),
    output,
    profile.export.delimiter,
  );
}
export function validate(
  profile: Profile,
  scope: Scope,
  files: FileEvidence[],
  configId: string,
): Validation {
  const findings: Finding[] = [],
    addFinding: AddFinding = (f) =>
      findings.push({ id: "C" + (findings.length + 1), ...f });
  const active = files.filter((f) => f.active);
  const sources = active.filter((f) => f.kind === "source");
  if (!sources.length)
    addFinding({
      check: "Source coverage",
      status: "BLOCKED",
      message: "Upload at least one source CSV.",
    });
  const { rows, corrections } = prepare(profile, sources, addFinding);
  if (sources.length && !rows.length)
    addFinding({
      check: "Source coverage",
      status: "BLOCKED",
      message: "No valid source rows are available.",
    });
  for (const d of ["scenario", "year", "period"] as const)
    if (!profile.dimensions[d]?.includes(scope[d]))
      addFinding({
        check: "Period scope",
        status: "BLOCKED",
        message: "Scope is not in the approved " + d + " dimension.",
      });
  for (const e of scope.entities)
    if (!profile.dimensions.entity.includes(e))
      addFinding({
        check: "Period scope",
        status: "BLOCKED",
        message: "Unknown scope entity: " + e,
      });
  for (const r of rows) {
    for (const d of ["scenario", "year", "period"] as const)
      if (r.values[d] !== scope[d])
        addFinding({
          check: "Period scope",
          status: "FAIL",
          file: r.fileName,
          line: r.line,
          field: d,
          expected: scope[d],
          actual: r.values[d],
          message: "Record is outside the requested period.",
        });
    if (!scope.entities.includes(r.values.entity))
      addFinding({
        check: "Entity scope",
        status: "FAIL",
        file: r.fileName,
        line: r.line,
        message: "Record is outside the requested entity scope.",
        actual: r.values.entity,
      });
  }
  for (const e of scope.entities)
    if (!rows.some((r) => r.values.entity === e))
      addFinding({
        check: "Entity scope",
        status: "BLOCKED",
        message: "No evidence for expected entity: " + e,
      });
  const manifests = active.filter((f) => f.kind === "coverage");
  if (manifests.length !== 1)
    addFinding({
      check: "Source coverage",
      status: "BLOCKED",
      message:
        "Upload exactly one independently prepared coverage CSV (source_id, entity, currency, row_count, total, absolute_total).",
    });
  else {
    try {
      const t = parseCsv(manifests[0].content),
        dims = ["source_id", "entity", "currency"];
      for (const h of [...dims, "row_count", "total", "absolute_total"])
        if (!t.headers.includes(h))
          throw new Error("Coverage is missing header: " + h);
      if (!t.rows.length) throw new Error("Coverage file is empty");
      const observed = groups(rows, dims),
        seen = new Set<string>();
      for (const m of t.rows) {
        const k = keyOf(m, dims);
        if (seen.has(k)) throw new Error("Duplicate coverage group");
        seen.add(k);
        if (
          !/^\d+$/.test(m.row_count) ||
          Number(m.row_count) > 10000 ||
          Number(m.row_count) < 1
        )
          throw new Error(
            "Coverage row_count must be an integer between 1 and 10,000",
          );
        const expectedTotal = dec(m.total),
          expectedAbsolute = dec(m.absolute_total);
        if (expectedAbsolute.n < 0n)
          throw new Error("Coverage absolute_total cannot be negative");
        if (
          !scope.entities.includes(m.entity) ||
          !profile.dimensions.currency.includes(m.currency)
        )
          throw new Error(
            "Coverage contains an entity or currency outside the scope",
          );
        const group = observed.get(k) || [];
        let total = zero(),
          absolute = zero();
        for (const r of group) {
          const a = dec(r.raw[profile.sourceColumns.amount || "amount"]);
          total = add(total, a);
          absolute = add(absolute, abs(a));
        }
        const ok =
          group.length === Number(m.row_count) &&
          eq(total, expectedTotal) &&
          eq(absolute, expectedAbsolute);
        addFinding({
          check: "Source coverage",
          status: ok ? "PASS" : "FAIL",
          message:
            "Independent count, signed total and absolute total: " +
            (ok ? "matched." : "do not match.") +
            " Rows " +
            group.length +
            "/" +
            m.row_count +
            "; absolute total " +
            fmt(absolute) +
            "/" +
            m.absolute_total,
          actual: fmt(total),
          expected: m.total,
          difference: fmt(sub(total, expectedTotal)),
          pov: Object.fromEntries(dims.map((d) => [d, m[d]])),
        });
      }
      for (const k of observed.keys())
        if (!seen.has(k))
          addFinding({
            check: "Source coverage",
            status: "FAIL",
            message:
              "Source group is absent from the independent coverage manifest: " +
              k,
          });
    } catch (e) {
      addFinding({
        check: "Source coverage",
        status: "BLOCKED",
        message: (e as Error).message,
      });
    }
  }
  const balanceDims = Object.keys(profile.dimensions).filter(
    (d) => !["account", "intercompany"].includes(d),
  );
  if (profile.trialBalance)
    for (const group of groups(rows, balanceDims).values()) {
      const total = sum(group);
      addFinding({
        check: "Trial balance",
        status: total.n === 0n ? "PASS" : "FAIL",
        message: "Debit-positive / credit-negative balance by full scope.",
        actual: fmt(total),
        expected: "0",
        difference: fmt(total),
        pov: Object.fromEntries(
          balanceDims.map((d) => [d, group[0].values[d]]),
        ),
      });
    }
  if (profile.journalBalance) {
    for (const r of rows)
      if (!r.values.journal_id)
        addFinding({
          check: "Journal balance",
          status: "BLOCKED",
          file: r.fileName,
          line: r.line,
          message: "journal_id is required when journal checks are enabled.",
        });
    for (const group of groups(
      rows.filter((r) => r.values.journal_id),
      [...balanceDims, "source_id", "journal_id"],
    ).values()) {
      const total = sum(group);
      addFinding({
        check: "Journal balance",
        status: total.n === 0n ? "PASS" : "FAIL",
        message: "Journal " + group[0].values.journal_id,
        actual: fmt(total),
        expected: "0",
        difference: fmt(total),
        pov: {
          entity: group[0].values.entity,
          currency: group[0].values.currency,
        },
      });
    }
  }
  if (profile.intercompany.enabled) {
    const icRows = rows.filter(
      (r) => r.values.intercompany !== profile.intercompany.noPartner,
    );
    const dims = Object.keys(profile.dimensions).sort(),
      byCell = groups(icRows, dims),
      checked = new Set<string>();
    for (const [k, group] of byCell) {
      if (checked.has(k)) continue;
      const v = group[0].values,
        pair = profile.intercompany.pairs.find(
          (p) => p.account === v.account || p.counterAccount === v.account,
        );
      if (!pair) {
        addFinding({
          check: "Intercompany matching",
          status: "BLOCKED",
          message: "No reciprocal account rule for " + v.account,
        });
        continue;
      }
      const counter = {
        ...v,
        entity: v.intercompany,
        intercompany: v.entity,
        account:
          pair.account === v.account ? pair.counterAccount : pair.account,
      };
      const counterKey = keyOf(counter, dims),
        other = byCell.get(counterKey);
      if (v.entity === v.intercompany) {
        addFinding({
          check: "Intercompany matching",
          status: "FAIL",
          message: "An entity cannot be its own intercompany counterparty.",
          pov: v,
        });
        continue;
      }
      if (!other) {
        addFinding({
          check: "Intercompany matching",
          status: "BLOCKED",
          message:
            "Reciprocal record is missing in the same currency and full dimension scope. Cross-currency elimination needs an independently approved expected result.",
          pov: v,
        });
        continue;
      }
      checked.add(k);
      checked.add(counterKey);
      const total = add(sum(group), sum(other));
      addFinding({
        check: "Intercompany matching",
        status: total.n === 0n ? "PASS" : "FAIL",
        message: "Reciprocal balances " + v.entity + " / " + v.intercompany,
        expected: "0",
        actual: fmt(total),
        difference: fmt(total),
        pov: { account: v.account, currency: v.currency },
      });
    }
    if (!icRows.length)
      addFinding({
        check: "Intercompany matching",
        status: "PASS",
        message:
          "No intercompany records in this covered input scope; no elimination result is inferred.",
      });
  } else if (
    rows.some((r) => r.values.intercompany !== profile.intercompany.noPartner)
  )
    addFinding({
      check: "Intercompany applicability",
      status: "BLOCKED",
      message:
        "Intercompany records exist but the intercompany check is disabled.",
    });
  const fxPreview: Cell[] = [];
  if (profile.fx.enabled) {
    const rates = new Map<string, string>();
    try {
      const rateFiles = active.filter((f) => f.kind === "rates");
      if (rateFiles.length !== 1)
        throw new Error("Upload exactly one rate CSV for this period.");
      const t = parseCsv(rateFiles[0].content),
        rateDims = [
          "scenario",
          "year",
          "period",
          "from_currency",
          "to_currency",
          "rate_type",
        ];
      for (const h of [...rateDims, "rate"])
        if (!t.headers.includes(h))
          throw new Error("Missing rate header: " + h);
      for (const r of t.rows) {
        const key = keyOf(r, rateDims);
        if (rates.has(key)) throw new Error("Duplicate rate key: " + key);
        if (dec(r.rate).n <= 0n) throw new Error("Rates must be positive");
        if (
          r.scenario !== scope.scenario ||
          r.year !== scope.year ||
          r.period !== scope.period
        )
          throw new Error("Rate outside requested period");
        if (
          !profile.dimensions.currency.includes(r.from_currency) ||
          !profile.dimensions.currency.includes(r.to_currency) ||
          !r.rate_type
        )
          throw new Error("Unknown rate currency or empty rate type");
        rates.set(key, r.rate);
      }
      for (const r of rows) {
        const v = r.values,
          rateType = profile.fx.accountRateTypes[v.account];
        const key = keyOf(
          {
            ...v,
            from_currency: v.currency,
            to_currency: profile.fx.reportingCurrency,
            rate_type: rateType,
          },
          rateDims,
        );
        const rate =
          v.currency === profile.fx.reportingCurrency ? "1" : rates.get(key);
        if (!rate)
          addFinding({
            check: "FX coverage",
            status: "BLOCKED",
            file: r.fileName,
            line: r.line,
            message: "Missing approved rate: " + key,
          });
        else
          fxPreview.push({
            record_id: v.record_id,
            source_id: v.source_id,
            entity: v.entity,
            account: v.account,
            from_currency: v.currency,
            to_currency: profile.fx.reportingCurrency,
            rate_type: rateType,
            rate,
            source_amount: v.amount,
            estimate: fmt(
              round(
                mul(dec(v.amount), dec(rate)),
                profile.fx.scale,
                profile.fx.rounding,
              ),
            ),
          });
      }
      if (fxPreview.length === rows.length && rows.length)
        addFinding({
          check: "FX coverage",
          status: "PASS",
          message:
            "All required rates exist. Preview is a per-record multiplication estimate, not an FCCS translation/CTA certification.",
        });
    } catch (e) {
      addFinding({
        check: "FX coverage",
        status: "BLOCKED",
        message: (e as Error).message,
      });
    }
  }
  for (const rule of profile.rules) evaluateRule(rule, rows, addFinding);
  for (const control of profile.externalControls)
    addFinding({
      check: control.name,
      status: "BLOCKED",
      message:
        "This application has no implemented check for this required control: " +
        control.reason,
    });
  let output = "";
  try {
    output = makeOutput(profile, rows);
  } catch (e) {
    addFinding({
      check: "Export precision",
      status: "BLOCKED",
      message: (e as Error).message,
    });
  }
  if (
    !findings.some(
      (f) => f.check === "Source records" && f.status !== "PASS",
    ) &&
    rows.length
  )
    addFinding({
      check: "Source records",
      status: "PASS",
      message:
        rows.length +
        " records have valid identifiers, exact amounts and configured dimension members.",
    });
  return {
    id: randomUUID(),
    at: new Date().toISOString(),
    inputHash: inputHash(profile, scope, files),
    scope: structuredClone(scope),
    configId,
    ...summarize(findings),
    findings,
    rows,
    corrections,
    output,
    fxPreview,
  };
}
/** Compare canonical output files at every full-dimensional cell. Missing/duplicate cells never net away. */
export function compareOutput(
  profile: Profile,
  expectedText: string,
  actualText: string,
): {
  status: "PASS" | "FAIL" | "BLOCKED";
  findings: Finding[];
  counts: Record<"PASS" | "FAIL" | "BLOCKED", number>;
} {
  const findings: Finding[] = [],
    addFinding: AddFinding = (f) =>
      findings.push({ id: "V" + (findings.length + 1), ...f });
  const dimensions = Object.keys(profile.dimensions).sort();
  function read(text: string, label: string) {
    const table = parseCsv(text, profile.export.delimiter),
      cells = new Map<string, Cell>();
    for (const c of profile.export.columns)
      if (!table.headers.includes(c.header))
        throw new Error(label + " is missing output header " + c.header);
    if (
      table.headers.length !== profile.export.columns.length ||
      table.headers.some((h, i) => h !== profile.export.columns[i]?.header)
    )
      throw new Error(
        label +
          " has unexpected output columns or column order; the qualified layout must match exactly",
      );
    if (!table.rows.length) throw new Error(label + " has no cells");
    for (const [i, raw] of table.rows.entries()) {
      const v = Object.fromEntries(
        profile.export.columns.map((c) => [c.field, raw[c.header]]),
      );
      dec(v.amount);
      for (const d of dimensions)
        if (!profile.dimensions[d].includes(v[d]))
          throw new Error(
            label +
              " contains unknown member for " +
              d +
              " at line " +
              table.lines[i],
          );
      const key = keyOf(v, dimensions);
      if (cells.has(key))
        throw new Error(
          label +
            " contains a duplicate full-dimensional cell at line " +
            table.lines[i],
        );
      cells.set(key, v);
    }
    return cells;
  }
  try {
    const expected = read(expectedText, "Expected file"),
      actual = read(actualText, "Returned file");
    for (const key of new Set([...expected.keys(), ...actual.keys()])) {
      const e = expected.get(key),
        a = actual.get(key),
        pov = Object.fromEntries(dimensions.map((d) => [d, (e || a)![d]]));
      if (!e || !a)
        addFinding({
          check: "Returned FCCS cells",
          status: "FAIL",
          message: !a
            ? "Expected cell is missing from FCCS output."
            : "Unexpected cell is present in FCCS output.",
          expected: e?.amount,
          actual: a?.amount,
          pov,
        });
      else {
        const difference = sub(dec(a.amount), dec(e.amount));
        addFinding({
          check: "Returned FCCS cells",
          status: difference.n === 0n ? "PASS" : "FAIL",
          message:
            difference.n === 0n
              ? "Exact cell match."
              : "Amount differs at this full-dimensional cell.",
          expected: e.amount,
          actual: a.amount,
          difference: fmt(difference),
          pov,
        });
      }
    }
  } catch (e) {
    addFinding({
      check: "Returned FCCS cells",
      status: "BLOCKED",
      message: (e as Error).message,
    });
  }
  return { ...summarize(findings), findings };
}
