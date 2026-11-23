import test from "node:test";
import assert from "node:assert/strict";
import { add, dec, eq, fmt, mul, round } from "../lib/studio/decimal.ts";
import { csv, parseCsv } from "../lib/studio/csv.ts";
import {
  compareOutput,
  hash,
  validate,
  prepare,
  evaluateRule,
} from "../lib/studio/engine.ts";
import { profileSchema } from "../lib/studio/schema.ts";
import type {
  FileEvidence,
  FileKind,
  Finding,
  Rule,
} from "../lib/studio/schema.ts";
import { sampleFiles, sampleProfile } from "../lib/studio/samples.ts";
const samples = sampleFiles();
const scope = {
  scenario: "Actual",
  year: "FY26",
  period: "Nov",
  entities: ["US01", "US02"],
};
const evidence = (kind: FileKind, content: string): FileEvidence => ({
  id: kind,
  kind,
  name: kind + ".csv",
  content,
  hash: hash(content),
  uploadedBy: "preparer",
  at: "",
  active: true,
});
const files = () => [
  evidence("source", samples["source.csv"]),
  evidence("coverage", samples["coverage.csv"]),
  evidence("rates", samples["rates.csv"]),
];
function changeSource(
  transform: (rows: Record<string, string>[]) => Record<string, string>[],
) {
  const f = files(),
    table = parseCsv(f[0].content);
  f[0] = evidence("source", csv(table.headers, transform(table.rows)));
  return f;
}
test("exact decimal arithmetic preserves cents above JavaScript safe integer", () => {
  assert.equal(
    fmt(add(dec("9007199254740993.01"), dec("0.02"))),
    "9007199254740993.03",
  );
  assert.equal(fmt(mul(dec("123.456"), dec("0.1"))), "12.3456");
  assert(eq(dec("-0.00"), dec("0")));
});
test("explicit rounding handles ties, negatives, JPY and KWD", () => {
  assert.equal(fmt(round(dec("1.225"), 2, "HALF_EVEN")), "1.22");
  assert.equal(fmt(round(dec("1.225"), 2, "HALF_UP")), "1.23");
  assert.equal(fmt(round(dec("-1.235"), 2, "HALF_EVEN")), "-1.24");
  assert.equal(fmt(round(dec("123.5"), 0, "HALF_EVEN")), "124");
  assert.equal(fmt(round(dec("1.2345"), 3, "HALF_EVEN")), "1.234");
});
test("numeric contract rejects floats, exponents, commas and precision overflow", () => {
  for (const v of [
    "1e3",
    "1,000.00",
    " 1",
    "NaN",
    "0.1234567890123456789",
    "9".repeat(39),
  ])
    assert.throws(() => dec(v));
  assert.throws(() => dec(12 as unknown as string));
});
test("CSV preserves quoted commas, CRLF, escaped quotes and physical line numbers", () => {
  const table = parseCsv('\uFEFFa,b\r\n"x,y","a""b"\r\n"multi\nline",c\r\n');
  assert.deepEqual(table.rows, [
    { a: "x,y", b: 'a"b' },
    { a: "multi\nline", b: "c" },
  ]);
  assert.deepEqual(table.lines, [2, 3]);
  assert.deepEqual(parseCsv(csv(table.headers, table.rows)).rows, table.rows);
});
test("CSV rejects duplicate headers, ragged rows and malformed quotes", () => {
  for (const value of ["a,a\n1,2", "a,b\n1", 'a,b\n"no end,1', 'a,b\n"x"z,2'])
    assert.throws(() => parseCsv(value));
});
test("complete synthetic period passes real controls and produces qualified output", () => {
  const p = profileSchema.parse(sampleProfile()),
    r = validate(p, scope, files(), "v1");
  assert.equal(r.status, "PASS", JSON.stringify(r.findings));
  assert.equal(r.rows.length, 8);
  assert.equal(
    compareOutput(p, samples["golden-target.csv"], r.output).status,
    "PASS",
  );
});
test("whitespace fails with an explicit correction preserving the original", () => {
  const f = files();
  f[0] = evidence("source", samples["source-with-error.csv"]);
  const r = validate(sampleProfile(), scope, f, "v1");
  assert.notEqual(r.status, "PASS");
  assert.equal(r.corrections.length, 1);
  assert.equal(r.corrections[0].line, 2);
  assert.equal(r.corrections[0].before, " Cash");
  assert.equal(f[0].content, samples["source-with-error.csv"]);
});
test("independent absolute controls detect dropped offsetting pairs", () => {
  const f = changeSource((rows) =>
    rows.filter((r) => !["Cash", "Equity"].includes(r.account)),
  );
  const r = validate(sampleProfile(), scope, f, "v1");
  assert(
    r.findings.some(
      (f) => f.check === "Source coverage" && f.status === "FAIL",
    ),
  );
  assert.notEqual(r.status, "PASS");
});
test("missing expected entity and absent source manifest block release", () => {
  const r = validate(sampleProfile(), scope, [files()[0]], "v1");
  assert.equal(r.status, "BLOCKED");
  const withoutEntity = validate(
    sampleProfile(),
    scope,
    changeSource((rows) => rows.filter((r) => r.entity === "US01")),
    "v1",
  );
  assert(
    withoutEntity.findings.some(
      (f) => f.check === "Entity scope" && f.status === "BLOCKED",
    ),
  );
});
test("duplicate stable IDs never silently deduplicate", () => {
  const r = validate(
    sampleProfile(),
    scope,
    changeSource((rows) => [...rows, rows[0]]),
    "v1",
  );
  assert(r.findings.some((f) => f.message.includes("Duplicate source_id")));
});
test("unknown custom dimension and wrong period fail", () => {
  const r = validate(
    sampleProfile(),
    scope,
    changeSource((rows) =>
      rows.map((r, i) =>
        i === 0
          ? { ...r, product: "Unknown" }
          : i === 1
            ? { ...r, period: "Oct" }
            : r,
      ),
    ),
    "v1",
  );
  assert(r.findings.some((f) => f.field === "product"));
  assert(
    r.findings.some((f) => f.check === "Period scope" && f.status === "FAIL"),
  );
});
test("unknown account is not automatically guessed", () => {
  const r = validate(
    sampleProfile(),
    scope,
    changeSource((rows) =>
      rows.map((r, i) => (i === 0 ? { ...r, account: "CASH_UNKNOWN" } : r)),
    ),
    "v1",
  );
  assert.notEqual(r.status, "PASS");
  assert.equal(r.corrections.length, 0);
});
test("account mapping is explicit and signs remain exact", () => {
  const p = sampleProfile();
  p.mappings = { account: { "1000": "Cash" } };
  const f = changeSource((rows) =>
    rows.map((r) => (r.account === "Cash" ? { ...r, account: "1000" } : r)),
  );
  assert.equal(validate(p, scope, f, "v1").status, "PASS");
  p.signs.Cash = "-1";
  assert.equal(validate(p, scope, f, "v2").status, "FAIL");
});
test("intercompany mismatch is detected even with a balancing offset", () => {
  const r = validate(
    sampleProfile(),
    scope,
    changeSource((rows) =>
      rows.map((r) =>
        r.entity === "US02" && r.account === "IC_AP"
          ? { ...r, amount: "-124.99" }
          : r.entity === "US02" && r.account === "IC_Offset"
            ? { ...r, amount: "124.99" }
            : r,
      ),
    ),
    "v1",
  );
  assert(
    r.findings.some(
      (f) =>
        f.check === "Intercompany matching" &&
        f.status === "FAIL" &&
        f.difference === "0.01",
    ),
  );
});
test("missing reciprocal intercompany record is BLOCKED", () => {
  const r = validate(
    sampleProfile(),
    scope,
    changeSource((rows) => rows.filter((r) => r.account !== "IC_AP")),
    "v1",
  );
  assert(
    r.findings.some(
      (f) => f.check === "Intercompany matching" && f.status === "BLOCKED",
    ),
  );
});
test("intercompany feature cannot be disabled while IC data exists", () => {
  const p = sampleProfile();
  p.intercompany.enabled = false;
  p.exclusions.intercompany = "No intercompany is expected";
  assert.equal(validate(p, scope, files(), "v1").status, "BLOCKED");
});
test("missing, duplicate and negative rates block; rates never default silently", () => {
  for (const content of [
    "",
    samples["rates.csv"] + "Actual,FY26,Nov,USD,USD,Average,1\n",
    samples["rates.csv"].replace(",1\r", ",-1\r"),
  ]) {
    const f = files();
    f[2] = evidence("rates", content);
    assert.equal(validate(sampleProfile(), scope, f, "v1").status, "BLOCKED");
  }
});
test("a missing foreign currency rate blocks despite valid member metadata", () => {
  const p = sampleProfile();
  p.entityCurrencies.US01 = "EUR";
  p.intercompany.enabled = false;
  const f = changeSource((rows) =>
    rows.map((r) => ({
      ...r,
      intercompany: "FCCS_No Intercompany",
      currency: r.entity === "US01" ? "EUR" : "USD",
    })),
  );
  assert(
    validate(p, scope, f, "v1").findings.some(
      (f) =>
        f.check === "FX coverage" &&
        f.status === "BLOCKED" &&
        f.message.includes("Missing approved rate"),
    ),
  );
});
test("journal differences do not net across journal IDs", () => {
  const r = validate(
    sampleProfile(),
    scope,
    changeSource((rows) =>
      rows.map((r, i) => (i === 0 ? { ...r, journal_id: "OTHER" } : r)),
    ),
    "v1",
  );
  assert(
    r.findings.filter(
      (f) => f.check === "Journal balance" && f.status === "FAIL",
    ).length >= 2,
  );
});
test("unsupported required controls always block", () => {
  const p = sampleProfile();
  p.externalControls = [
    {
      name: "Ownership changes",
      reason: "Need approved ownership calculation",
    },
  ];
  assert.equal(validate(p, scope, files(), "v1").status, "BLOCKED");
});
test("custom rule detects a missing member in one entity, not just global presence", () => {
  const p = sampleProfile(),
    { rows } = prepare(
      p,
      files().filter((f) => f.kind === "source"),
      () => {},
    );
  const rule: Rule = {
    id: "CASH",
    name: "Cash is required",
    type: "required_member",
    groupBy: ["entity", "currency", "scenario", "year", "period"],
    filter: { account: ["Cash"] },
    expected: "0",
    memberDimension: "account",
    member: "Cash",
  };
  const findings: Finding[] = [];
  evaluateRule(
    rule,
    rows.filter(
      (r) => r.values.entity !== "US02" || r.values.account !== "Cash",
    ),
    (f) => findings.push({ ...f, id: "" }),
  );
  assert(findings.some((f) => f.status === "FAIL" && f.pov?.entity === "US02"));
});
test("custom rules reject cross-currency or cross-period netting configuration", () => {
  const p = sampleProfile();
  p.rules = [
    {
      id: "r",
      name: "Net",
      type: "sum_zero",
      groupBy: ["entity"],
      filter: {},
      expected: "0",
      memberDimension: "account",
      member: "",
    },
  ];
  assert.throws(() => profileSchema.parse(p));
});
test("profile refuses missing dimensions, invalid mappings, unknown default and dropped export columns", () => {
  const variations = [
    () => {
      const p = sampleProfile();
      delete (p.dimensions as Record<string, string[]>).entity;
      return p;
    },
    () => {
      const p = sampleProfile();
      p.mappings = { account: { bad: "Unknown" } };
      return p;
    },
    () => {
      const p = sampleProfile();
      p.defaults.product = "Wrong";
      return p;
    },
    () => {
      const p = sampleProfile();
      p.export.columns.pop();
      return p;
    },
  ];
  for (const make of variations)
    assert.throws(() => profileSchema.parse(make()));
});
test("returned one-cent difference is an exact FAIL", () => {
  const result = compareOutput(
    sampleProfile(),
    samples["golden-target.csv"],
    samples["returned-cent-error.csv"],
  );
  assert.equal(result.status, "FAIL");
  assert(result.findings.some((f) => f.difference === "0.01"));
});
test("offsetting returned errors remain separate cell failures", () => {
  const table = parseCsv(samples["golden-target.csv"]);
  table.rows[0].amount = fmt(add(dec(table.rows[0].amount), dec("0.01")));
  table.rows[1].amount = fmt(add(dec(table.rows[1].amount), dec("-0.01")));
  const result = compareOutput(
    sampleProfile(),
    samples["golden-target.csv"],
    csv(table.headers, table.rows),
  );
  assert.equal(result.counts.FAIL, 2);
});
test("returned missing, unexpected and duplicate full POV cells are not a pass", () => {
  const table = parseCsv(samples["golden-target.csv"]);
  assert.equal(
    compareOutput(
      sampleProfile(),
      samples["golden-target.csv"],
      csv(table.headers, table.rows.slice(1)),
    ).status,
    "FAIL",
  );
  assert.equal(
    compareOutput(
      sampleProfile(),
      samples["golden-target.csv"],
      csv(table.headers, [...table.rows, table.rows[0]]),
    ).status,
    "BLOCKED",
  );
  assert.equal(
    compareOutput(
      sampleProfile(),
      samples["golden-target.csv"],
      csv([...table.headers, "unknown_dimension"], table.rows),
    ).status,
    "BLOCKED",
  );
});
test("exact decimal serialization is stable across a range of signed scales", () => {
  for (let i = -200; i < 200; i++) {
    const a = dec(i + ".01"),
      b = dec("0.001");
    assert(eq(add(add(a, b), dec("-0.001")), a));
  }
});
test("qualified target column order cannot change unnoticed", () => {
  const table = parseCsv(samples["golden-target.csv"]);
  assert.equal(
    compareOutput(
      sampleProfile(),
      samples["golden-target.csv"],
      csv([...table.headers].reverse(), table.rows),
    ).status,
    "BLOCKED",
  );
});
