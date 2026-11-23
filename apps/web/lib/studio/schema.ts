import { z } from "zod";
import { dec } from "./decimal.ts";
export const CORE_DIMENSIONS = [
  "scenario",
  "year",
  "period",
  "entity",
  "account",
  "currency",
  "view",
  "movement",
  "data_source",
  "consolidation",
  "intercompany",
] as const;
const name = z
  .string()
  .trim()
  .min(1)
  .max(120)
  .refine(
    (v) => !/[\u0000-\u001f]/.test(v),
    "Control characters are not allowed",
  );
const key = z
  .string()
  .regex(/^[a-z][a-z0-9_]{0,49}$/)
  .refine(
    (v) =>
      ![
        "__proto__",
        "constructor",
        "prototype",
        "amount",
        "record_id",
        "source_id",
        "journal_id",
      ].includes(v),
    "Reserved field name",
  );
const money = z.string().refine((v) => {
  try {
    dec(v);
    return true;
  } catch {
    return false;
  }
}, "Use a decimal string, maximum 38 digits / 18 decimal places");
const stringMap = z.record(z.string(), z.string().max(200));
export const ruleSchema = z
  .object({
    id: name,
    name,
    type: z.enum(["sum_zero", "sum_equals", "required_member"]),
    filter: z.record(z.string(), z.array(name).min(1)).default({}),
    groupBy: z
      .array(name)
      .default(["entity", "currency", "scenario", "year", "period"]),
    expected: money.default("0"),
    memberDimension: z.string().default("account"),
    member: z.string().default(""),
  })
  .strict();
export const profileSchema = z
  .object({
    name,
    application: name,
    cube: name.default("Consol"),
    dimensions: z.record(key, z.array(name).min(1).max(5000)),
    sourceColumns: stringMap.default({}),
    defaults: stringMap.default({}),
    mappings: z.record(z.string(), stringMap).default({}),
    signs: z.record(z.string(), z.enum(["1", "-1"])).default({}),
    entityCurrencies: stringMap,
    trialBalance: z.boolean().default(true),
    journalBalance: z.boolean().default(false),
    intercompany: z
      .object({
        enabled: z.boolean(),
        noPartner: name,
        pairs: z
          .array(z.object({ account: name, counterAccount: name }).strict())
          .max(100),
      })
      .strict(),
    fx: z
      .object({
        enabled: z.boolean(),
        reportingCurrency: name,
        scale: z.number().int().min(0).max(18),
        rounding: z.enum(["HALF_EVEN", "HALF_UP"]),
        accountRateTypes: stringMap,
      })
      .strict(),
    exclusions: z
      .object({
        trialBalance: z.string(),
        journals: z.string(),
        intercompany: z.string(),
        fx: z.string(),
      })
      .strict(),
    rules: z.array(ruleSchema).max(100),
    externalControls: z
      .array(z.object({ name, reason: name }).strict())
      .max(50),
    export: z
      .object({
        delimiter: z.enum([",", ";", "\t"]),
        loadMode: z.enum(["Merge", "Replace"]),
        columns: z
          .array(z.object({ header: name, field: name }).strict())
          .min(1)
          .max(40),
      })
      .strict(),
  })
  .strict()
  .superRefine((p, ctx) => {
    const issue = (message: string) =>
      ctx.addIssue({ code: "custom", message });
    for (const d of CORE_DIMENSIONS)
      if (!p.dimensions[d]) issue("Missing required dimension: " + d);
    if (Object.keys(p.dimensions).length > 30) issue("Maximum 30 dimensions");
    for (const [d, members] of Object.entries(p.dimensions))
      if (new Set(members).size !== members.length)
        issue("Duplicate member in " + d);
    for (const [d, value] of Object.entries(p.defaults))
      if (!p.dimensions[d]?.includes(value))
        issue("Unknown default member: " + d + "=" + value);
    for (const [d, mappings] of Object.entries(p.mappings))
      for (const v of Object.values(mappings))
        if (!p.dimensions[d]?.includes(v))
          issue("Unknown mapping target: " + d + "=" + v);
    const allowedFields = [
      ...Object.keys(p.dimensions),
      "amount",
      "source_id",
      "record_id",
      "journal_id",
    ];
    for (const field of Object.keys(p.sourceColumns))
      if (!allowedFields.includes(field))
        issue("Unknown source column field: " + field);
    if (
      new Set(Object.values(p.sourceColumns)).size !==
      Object.values(p.sourceColumns).length
    )
      issue("Source columns must be unique");
    for (const e of p.dimensions.entity || [])
      if (!p.dimensions.currency?.includes(p.entityCurrencies[e]))
        issue("Missing or invalid base currency for entity: " + e);
    for (const a of Object.keys(p.signs))
      if (!p.dimensions.account?.includes(a))
        issue("Unknown sign account: " + a);
    for (const [enabled, reason, label] of [
      [p.trialBalance, p.exclusions.trialBalance, "Trial balance"],
      [p.journalBalance, p.exclusions.journals, "Journals"],
      [p.intercompany.enabled, p.exclusions.intercompany, "Intercompany"],
      [p.fx.enabled, p.exclusions.fx, "FX"],
    ] as const)
      if (!enabled && reason.trim().length < 8)
        issue(label + " requires a reason when disabled");
    if (p.intercompany.enabled && !p.intercompany.pairs.length)
      issue("Intercompany account pairs are required");
    const pairAccounts = new Set<string>();
    for (const pair of p.intercompany.pairs)
      for (const a of new Set([pair.account, pair.counterAccount])) {
        if (!p.dimensions.account?.includes(a))
          issue("Unknown intercompany account: " + a);
        if (pairAccounts.has(a))
          issue("Intercompany account appears in more than one pair: " + a);
        pairAccounts.add(a);
      }
    if (!p.dimensions.intercompany?.includes(p.intercompany.noPartner))
      issue("No-partner member is missing from intercompany dimension");
    if (p.fx.enabled) {
      if (!p.dimensions.currency?.includes(p.fx.reportingCurrency))
        issue("Reporting currency is not in Currency");
      for (const a of p.dimensions.account || [])
        if (!p.fx.accountRateTypes[a])
          issue("Missing rate type for account: " + a);
    }
    const fields = p.export.columns.map((c) => c.field),
      headers = p.export.columns.map((c) => c.header);
    if (
      new Set(fields).size !== fields.length ||
      new Set(headers).size !== headers.length
    )
      issue("Export fields and headers must be unique");
    for (const d of [...Object.keys(p.dimensions), "amount"])
      if (!fields.includes(d)) issue("Export must include " + d);
    for (const f of fields)
      if (![...Object.keys(p.dimensions), "amount"].includes(f))
        issue(
          "Export fields must be dimensions or amount; record lineage stays in the evidence report: " +
            f,
        );
    const ruleIds = new Set<string>();
    for (const r of p.rules) {
      if (ruleIds.has(r.id)) issue("Duplicate rule ID: " + r.id);
      ruleIds.add(r.id);
      if (new Set(r.groupBy).size !== r.groupBy.length)
        issue("Duplicate group in rule " + r.id);
      for (const d of r.groupBy)
        if (!p.dimensions[d]) issue("Unknown rule group: " + d);
      for (const d of ["currency", "scenario", "year", "period"])
        if (!r.groupBy.includes(d)) issue("Rule must group by " + d);
      for (const [d, members] of Object.entries(r.filter))
        for (const m of members)
          if (!p.dimensions[d]?.includes(m))
            issue("Unknown rule filter: " + d + "=" + m);
      if (
        r.type === "required_member" &&
        !p.dimensions[r.memberDimension]?.includes(r.member)
      )
        issue("Unknown required member in " + r.id);
    }
  });
export type Profile = z.infer<typeof profileSchema>;
export type Rule = z.infer<typeof ruleSchema>;
export const scopeSchema = z
  .object({
    scenario: name,
    year: name,
    period: name,
    entities: z.array(name).min(1).max(5000),
  })
  .strict()
  .refine(
    (v) => new Set(v.entities).size === v.entities.length,
    "Duplicate scope entities",
  );
export type Scope = z.infer<typeof scopeSchema>;
export const fileKindSchema = z.enum([
  "source",
  "coverage",
  "rates",
  "golden_source",
  "golden_target",
  "returned",
  "expected_result",
  "returned_result",
]);
export type FileKind = z.infer<typeof fileKindSchema>;
export type FileEvidence = {
  id: string;
  kind: FileKind;
  name: string;
  content: string;
  hash: string;
  uploadedBy: string;
  at: string;
  active: boolean;
  parentId?: string;
};
export type Cell = Record<string, string>;
export type PreparedRow = {
  values: Cell;
  raw: Cell;
  fileId: string;
  fileName: string;
  line: number;
};
export type Status = "PASS" | "FAIL" | "BLOCKED";
export type Finding = {
  id: string;
  check: string;
  status: Status;
  message: string;
  file?: string;
  line?: number;
  field?: string;
  expected?: string;
  actual?: string;
  difference?: string;
  pov?: Cell;
};
export type Correction = {
  fileId: string;
  line: number;
  field: string;
  before: string;
  after: string;
  reason: string;
};
export type Validation = {
  id: string;
  at: string;
  inputHash: string;
  scope: Scope;
  configId: string;
  status: Status;
  findings: Finding[];
  rows: PreparedRow[];
  corrections: Correction[];
  counts: Record<Status, number>;
  output: string;
  fxPreview: Cell[];
};
