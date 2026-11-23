import { csv } from "./csv.ts";
import { makeOutput, prepare } from "./engine.ts";
import { CORE_DIMENSIONS } from "./schema.ts";
import type { Cell, Profile } from "./schema.ts";
export function sampleProfile(): Profile {
  const dimensions = {
    scenario: ["Actual"],
    year: ["FY26"],
    period: [
      "Jan",
      "Feb",
      "Mar",
      "Apr",
      "May",
      "Jun",
      "Jul",
      "Aug",
      "Sep",
      "Oct",
      "Nov",
      "Dec",
    ],
    entity: ["US01", "US02"],
    account: ["Cash", "Equity", "IC_AR", "IC_AP", "IC_Offset"],
    currency: ["USD", "EUR", "GBP", "JPY", "KWD"],
    view: ["FCCS_Periodic"],
    movement: ["FCCS_Mvmts_NetIncome"],
    data_source: ["FCCS_Data Input"],
    consolidation: ["FCCS_Entity Input"],
    intercompany: ["FCCS_No Intercompany", "US01", "US02"],
    product: ["No_Product"],
  };
  return {
    name: "Synthetic US close",
    application: "YOUR_FCCS_APP",
    cube: "Consol",
    dimensions,
    sourceColumns: {},
    defaults: {},
    mappings: {},
    signs: {},
    entityCurrencies: { US01: "USD", US02: "USD" },
    trialBalance: true,
    journalBalance: true,
    intercompany: {
      enabled: true,
      noPartner: "FCCS_No Intercompany",
      pairs: [{ account: "IC_AR", counterAccount: "IC_AP" }],
    },
    fx: {
      enabled: true,
      reportingCurrency: "USD",
      scale: 2,
      rounding: "HALF_EVEN",
      accountRateTypes: Object.fromEntries(
        dimensions.account.map((a) => [a, "Average"]),
      ),
    },
    exclusions: { trialBalance: "", journals: "", intercompany: "", fx: "" },
    rules: [],
    externalControls: [],
    export: {
      delimiter: ",",
      loadMode: "Replace",
      columns: [...CORE_DIMENSIONS, "product", "amount"].map((field) => ({
        header: field,
        field,
      })),
    },
  };
}
export function sampleFiles() {
  const p = sampleProfile(),
    rows: Cell[] = [];
  for (const [entity, amount, ic, partner] of [
    ["US01", "1000.00", "125.00", "US02"],
    ["US02", "800.00", "-125.00", "US01"],
  ]) {
    for (const [i, [account, value, intercompany]] of [
      ["Cash", amount, p.intercompany.noPartner],
      ["Equity", "-" + amount, p.intercompany.noPartner],
      [entity === "US01" ? "IC_AR" : "IC_AP", ic, partner],
      [
        "IC_Offset",
        entity === "US01" ? "-125.00" : "125.00",
        p.intercompany.noPartner,
      ],
    ].entries()) {
      rows.push({
        source_id: "ERP_" + entity,
        record_id: entity + "-" + (i + 1),
        journal_id: "J-" + entity,
        scenario: "Actual",
        year: "FY26",
        period: "Nov",
        entity,
        account,
        currency: "USD",
        view: "FCCS_Periodic",
        movement: "FCCS_Mvmts_NetIncome",
        data_source: "FCCS_Data Input",
        consolidation: "FCCS_Entity Input",
        intercompany,
        product: "No_Product",
        amount: value,
      });
    }
  }
  const headers = [
    "source_id",
    "record_id",
    "journal_id",
    ...Object.keys(p.dimensions),
    "amount",
  ];
  const clean = csv(headers, rows),
    error = csv(
      headers,
      rows.map((r, i) => (i === 0 ? { ...r, account: " Cash" } : r)),
    );
  const prepared = prepare(
    p,
    [
      {
        id: "sample",
        kind: "source",
        name: "source.csv",
        content: clean,
        hash: "",
        uploadedBy: "sample",
        at: "",
        active: true,
      },
    ],
    () => {},
  );
  const target = makeOutput(p, prepared.rows);
  return {
    "profile.json": JSON.stringify(p, null, 2),
    "source.csv": clean,
    "source-with-error.csv": error,
    "coverage.csv":
      "source_id,entity,currency,row_count,total,absolute_total\r\nERP_US01,US01,USD,4,0.00,2250.00\r\nERP_US02,US02,USD,4,0.00,1850.00\r\n",
    "rates.csv":
      "scenario,year,period,from_currency,to_currency,rate_type,rate\r\nActual,FY26,Nov,USD,USD,Average,1\r\n",
    "golden-source.csv": clean,
    "golden-target.csv": target,
    "returned-match.csv": target,
    "returned-cent-error.csv": target.replace("1000.00", "1000.01"),
    "README.txt":
      "SYNTHETIC EXAMPLE ONLY. These files have not been accepted by your Oracle application. Configure actual dimensions, rates, member mappings and Data Exchange headers. Golden target must be a historically accepted file; qualify against a real tenant job reference before production use. Coverage must come independently from the source system. The source-with-error.csv file has whitespace in its first account; request and approve the suggested correction, then validate again. Two identities demonstrate separation of preparation and approval. No elimination or consolidation is executed in this workbench.\r\n",
  };
}
