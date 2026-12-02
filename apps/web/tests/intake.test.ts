import test from "node:test";
import assert from "node:assert/strict";
import { inspectSources } from "../lib/studio/intake.ts";
import { csv, parseCsv } from "../lib/studio/csv.ts";
import { hash } from "../lib/studio/engine.ts";
import { sampleFiles, sampleProfile } from "../lib/studio/samples.ts";
import type { FileEvidence } from "../lib/studio/schema.ts";
const fixtures = sampleFiles();
function source(content: string, name = "source.csv"): FileEvidence {
  return {
    id: name,
    name,
    content,
    hash: hash(content),
    active: true,
    at: "",
    kind: "source",
    uploadedBy: "test",
  };
}

test("upload inspection works without rules or a profile, without inventing member validation", () => {
  const report = inspectSources([source(fixtures["source.csv"])]);
  assert.equal(report.status, "PASS");
  assert.equal(report.rowCount, 8);
  assert.equal(report.validAmounts, 8);
  assert.deepEqual(report.periods, [
    {
      scenario: "Actual",
      year: "FY26",
      period: "Nov",
      entities: ["US01", "US02"],
    },
  ]);
  assert.equal(report.totals[0].signed, "0.00");
  assert.equal(report.totals[0].absolute, "2250.00");
  assert(report.files[0].otherColumns.includes("product"));
  assert(
    !report.findings.some((f) =>
      /member|elimination|translation/.test(f.check),
    ),
  );
});

test("one cent is preserved above binary floating point's safe integer range, with periods and currencies separate", () => {
  const text =
    "Scenario,Years,Period,Entity,Account,Currency,Amount,source_id,record_id\r\n" +
    "Actual,FY26,Nov,E,A,USD,9007199254740992.01,S,1\r\n" +
    "Actual,FY26,Nov,E,A,USD,-9007199254740992.00,S,2\r\n" +
    "Actual,FY26,Dec,E,A,USD,-0.01,S,3\r\n" +
    "Actual,FY26,Nov,E,A,EUR,-0.01,S,4\r\n";
  const report = inspectSources([source(text)]);
  assert.equal(report.status, "PASS");
  assert.equal(report.periods.length, 2);
  assert.equal(report.totals.length, 3);
  assert.equal(report.totals[0].signed, "0.01");
  assert.equal(report.totals[0].absolute, "18014398509481984.01");
});

test("ambiguous headers, invalid amounts and duplicate files never pass inspection", () => {
  const text =
    "scenario,year,period,entity,account,currency,amount,Amount,source_id,record_id\nActual,FY26,Nov,E,A,USD,1,2,S,1\n";
  const ambiguous = inspectSources([source(text)]);
  assert.equal(ambiguous.status, "BLOCKED");
  assert(ambiguous.findings.some((f) => f.check === "Column mapping"));
  const invalid = inspectSources([
    source(fixtures["source.csv"].replace("1000.00", "1e3")),
  ]);
  assert.equal(invalid.status, "FAIL");
  assert(
    invalid.findings.some(
      (f) => f.check === "Exact amounts" && f.line === 2 && f.actual === "1e3",
    ),
  );
  const duplicate = inspectSources([
    source(fixtures["source.csv"]),
    source(fixtures["source.csv"], "copy.csv"),
  ]);
  assert.equal(duplicate.status, "FAIL");
  assert(duplicate.findings.some((f) => f.check === "Duplicate files"));
  assert.equal(
    duplicate.findings.filter((f) => f.check === "Duplicate records").length,
    8,
  );
});

test("inspection preserves original evidence, flags whitespace and respects explicit mappings", () => {
  const file = source(fixtures["source-with-error.csv"]);
  const before = file.content;
  const report = inspectSources([file], sampleProfile());
  assert.equal(report.status, "FAIL");
  assert(report.findings.some((f) => f.field === "account" && f.line === 2));
  assert.equal(file.content, before);
  const profile = sampleProfile();
  profile.sourceColumns.amount = "LedgerAmount";
  const explicit = inspectSources([source(fixtures["source.csv"])], profile);
  assert.equal(explicit.status, "BLOCKED");
  assert.equal(explicit.validAmounts, 0);
  assert(!explicit.files[0].columns.amount);
});

test("malformed CSV and missing source identities cannot claim successful checks", () => {
  assert.equal(inspectSources([source('amount\n"broken')]).status, "FAIL");
  const table = parseCsv(fixtures["source.csv"]);
  const text = csv(
    table.headers.filter((h) => !["source_id", "record_id"].includes(h)),
    table.rows,
  );
  const report = inspectSources([source(text)]);
  assert.equal(report.status, "BLOCKED");
  assert(report.findings.some((f) => f.check === "Source identity"));
  const missing = inspectSources([source(fixtures["source.csv"].replace("ERP_US01,US01-1,", "ERP_US01,,"))]);
  assert.equal(missing.status, "FAIL");
  assert(missing.findings.some((f) => f.field === "record_id" && f.line === 2));
});
