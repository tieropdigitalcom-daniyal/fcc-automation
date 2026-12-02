import { createHash } from "node:crypto";
import { parseCsv } from "./csv.ts";
import { abs, add, dec, fmt, zero } from "./decimal.ts";
import { CORE_DIMENSIONS } from "./schema.ts";
import type {
  Cell,
  FileEvidence,
  Finding,
  Profile,
  Scope,
  Status,
} from "./schema.ts";

export type Intake = {
  fingerprint: string;
  status: Status;
  counts: Record<Status, number>;
  findings: Finding[];
  files: {
    id: string;
    name: string;
    hash: string;
    rows: number;
    columns: Cell;
    otherColumns: string[];
  }[];
  rowCount: number;
  validAmounts: number;
  periods: Scope[];
  totals: {
    scenario: string;
    year: string;
    period: string;
    entity: string;
    currency: string;
    rows: number;
    signed: string;
    absolute: string;
  }[];
};
const normalize = (name: string) => name.toLowerCase().replace(/[ _-]/g, "");
const knownFields = [
  ...CORE_DIMENSIONS,
  "amount",
  "source_id",
  "record_id",
  "journal_id",
];

/** Inspection never treats members observed in a source as authoritative FCCS metadata. */
export function inspectSources(
  files: FileEvidence[],
  profile?: Profile,
): Intake {
  const sources = files.filter((f) => f.active && f.kind === "source");
  const result: Intake = {
    fingerprint: createHash("sha256")
      .update(
        JSON.stringify({
          profile,
          files: sources.map((f) => [f.id, f.hash]).sort(),
        }),
      )
      .digest("hex"),
    status: "BLOCKED",
    counts: { PASS: 0, FAIL: 0, BLOCKED: 0 },
    findings: [],
    files: [],
    rowCount: 0,
    validAmounts: 0,
    periods: [],
    totals: [],
  };
  const finding = (value: Omit<Finding, "id">) => {
    result.counts[value.status]++;
    result.findings.push({ id: "I" + (result.findings.length + 1), ...value });
  };
  if (!sources.length)
    finding({
      check: "Source files",
      status: "BLOCKED",
      message: "Upload your source CSV files to start automatic checking.",
    });
  const identifiers = new Map<string, string>(),
    fileHashes = new Map<string, string>();
  const periods = new Map<string, Scope>();
  const totals = new Map<
    string,
    {
      pov: Cell;
      rows: number;
      signed: ReturnType<typeof zero>;
      absolute: ReturnType<typeof zero>;
    }
  >();
  for (const file of sources) {
    const duplicate = fileHashes.get(file.hash);
    if (duplicate)
      finding({
        check: "Duplicate files",
        status: "FAIL",
        file: file.name,
        message:
          "Identical bytes were already uploaded as " +
          duplicate +
          ". Deactivate the duplicate; no rows were discarded.",
      });
    fileHashes.set(file.hash, file.name);
    let table;
    try {
      table = parseCsv(file.content);
    } catch (e) {
      finding({
        check: "CSV structure",
        status: "FAIL",
        file: file.name,
        message: (e as Error).message,
      });
      continue;
    }
    if (result.rowCount + table.rows.length > 10000) {
      finding({
        check: "Workload limit",
        status: "BLOCKED",
        message:
          "The active source files exceed 10,000 rows. Deactivate files or use a smaller close batch.",
      });
      break;
    }
    result.rowCount += table.rows.length;
    const columns: Cell = Object.create(null);
    const fields = profile
      ? [
          ...Object.keys(profile.dimensions),
          "amount",
          "source_id",
          "record_id",
          "journal_id",
        ]
      : knownFields;
    for (const field of fields) {
      // Once configured, only the explicit source contract is used; do not silently override it.
      const matches = profile
        ? table.headers.filter(
            (h) => h === (profile.sourceColumns[field] || field),
          )
        : table.headers.filter(
            (h) =>
              normalize(h) === normalize(field) ||
              (field === "year" && normalize(h) === "years"),
          );
      if (matches.length > 1)
        finding({
          check: "Column mapping",
          status: "BLOCKED",
          file: file.name,
          field,
          message: "Ambiguous columns for " + field + ": " + matches.join(", "),
        });
      else if (matches.length === 1) columns[field] = matches[0];
    }
    result.files.push({
      id: file.id,
      name: file.name,
      hash: file.hash,
      rows: table.rows.length,
      columns,
      otherColumns: table.headers.filter(
        (h) => !Object.values(columns).includes(h),
      ),
    });
    if (!table.rows.length)
      finding({
        check: "Source records",
        status: "FAIL",
        file: file.name,
        message: "This file has headers but no records.",
      });
    const required = profile
      ? [...Object.keys(profile.dimensions), "amount", "source_id", "record_id"]
      : [
          "scenario",
          "year",
          "period",
          "entity",
          "account",
          "currency",
          "amount",
          "source_id",
          "record_id",
        ];
    for (const field of required) {
      if (!columns[field] && !profile?.defaults[field])
        finding({
          check: "Required columns",
          status: "BLOCKED",
          file: file.name,
          field,
          message:
            "Missing " +
            field +
            ". Supply the column or an approved application mapping/default.",
        });
    }
    if (!profile && (!columns.source_id || !columns.record_id))
      finding({
        check: "Source identity",
        status: "BLOCKED",
        file: file.name,
        message:
          "Stable source_id and record_id columns are needed to verify duplicate records across files. File names and row numbers are not source record IDs.",
      });
    for (const [index, raw] of table.rows.entries()) {
      const line = table.lines[index],
        values: Cell = Object.create(null);
      for (const field of fields) {
        let value = columns[field]
          ? raw[columns[field]]
          : profile?.defaults[field] || "";
        if (value !== value.trim())
          finding({
            check: "Whitespace",
            status: "FAIL",
            file: file.name,
            line,
            field: columns[field] || field,
            actual: value,
            message:
              "Leading or trailing whitespace needs correction. The original file has been preserved.",
          });
        if (/[\u0000-\u001f\u007f]/.test(value))
          finding({
            check: "Control characters",
            status: "FAIL",
            file: file.name,
            line,
            field: columns[field] || field,
            message:
              "A dimension, identifier or amount contains a control character.",
          });
        if (required.includes(field) && columns[field] && !value)
          finding({
            check: "Missing values",
            status: "FAIL",
            file: file.name,
            line,
            field: columns[field],
            message: "Required value is empty.",
          });
        if (["source_id", "record_id"].includes(field) && value.length > 120)
          finding({ check: "Source identity", status: "FAIL", file: file.name, line, field: columns[field] || field, message: "Source and record identifiers must be at most 120 characters." });
        if (
          profile?.mappings[field] &&
          Object.hasOwn(profile.mappings[field], value)
        )
          value = profile.mappings[field][value];
        values[field] = value;
      }
      if (values.source_id && values.record_id) {
        const key = JSON.stringify([values.source_id, values.record_id]);
        const previous = identifiers.get(key);
        if (previous)
          finding({
            check: "Duplicate records",
            status: "FAIL",
            file: file.name,
            line,
            field: columns.record_id,
            actual: values.record_id,
            message:
              "source_id / record_id already occurs at " +
              previous +
              ". No record was removed.",
          });
        identifiers.set(key, file.name + ":" + line);
      }
      if (
        ["scenario", "year", "period", "entity"].every(
          (f) => values[f] && values[f] === values[f].trim(),
        )
      ) {
        const key = JSON.stringify([
          values.scenario,
          values.year,
          values.period,
        ]);
        const scope = periods.get(key) || {
          scenario: values.scenario,
          year: values.year,
          period: values.period,
          entities: [],
        };
        if (!scope.entities.includes(values.entity))
          scope.entities.push(values.entity);
        periods.set(key, scope);
      }
      if (columns.amount) {
        try {
          // Observed totals use the uploaded amount, before sign conversion. Never mix currencies or periods.
          const amount = dec(raw[columns.amount]);
          result.validAmounts++;
          const pov = Object.fromEntries(
            ["scenario", "year", "period", "entity", "currency"].map((f) => [
              f,
              values[f] || "(not supplied)",
            ]),
          );
          const key = JSON.stringify(pov),
            group = totals.get(key) || {
              pov,
              rows: 0,
              signed: zero(),
              absolute: zero(),
            };
          group.rows++;
          group.signed = add(group.signed, amount);
          group.absolute = add(group.absolute, abs(amount));
          totals.set(key, group);
        } catch (e) {
          finding({
            check: "Exact amounts",
            status: "FAIL",
            file: file.name,
            line,
            field: columns.amount,
            actual: raw[columns.amount],
            message: (e as Error).message,
          });
        }
      }
    }
    finding({
      check: "CSV structure",
      status: "PASS",
      file: file.name,
      message:
        table.rows.length +
        " records parsed without altering the uploaded bytes.",
    });
  }
  if (result.rowCount && result.validAmounts === result.rowCount)
    finding({
      check: "Exact amounts",
      status: "PASS",
      message:
        "All uploaded amounts parsed with exact base-10 arithmetic; no rounding or floating-point conversion.",
    });
  result.periods = [...periods.values()].map((p) => ({
    ...p,
    entities: p.entities.sort(),
  }));
  result.totals = [...totals.values()].map((t) => ({
    scenario: t.pov.scenario,
    year: t.pov.year,
    period: t.pov.period,
    entity: t.pov.entity,
    currency: t.pov.currency,
    rows: t.rows,
    signed: fmt(t.signed),
    absolute: fmt(t.absolute),
  }));
  result.status = result.counts.FAIL
    ? "FAIL"
    : result.counts.BLOCKED
      ? "BLOCKED"
      : "PASS";
  return result;
}
