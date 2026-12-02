import test, { after } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { randomUUID, scryptSync } from "node:crypto";
import { act, gates, publicState } from "../lib/studio/service.ts";
import { closeStore, production, readWorkspace, verifyAudit } from "../lib/studio/store.ts";
import {
  encodeSession,
  login,
  newDemoSession,
  readSession,
  requireRole,
} from "../lib/studio/auth.ts";
import { sampleFiles } from "../lib/studio/samples.ts";
import { hash } from "../lib/studio/engine.ts";
import type { Actor, Workspace } from "../lib/studio/model.ts";
process.env.FCCS_MODE = "demo";
process.env.FCCS_DATA_DIR = await mkdtemp(
  path.join(os.tmpdir(), "fccs-studio-test-"),
);
if (process.env.FCCS_TEST_DATABASE_URL) {
  process.env.FCCS_DATABASE_URL = process.env.FCCS_TEST_DATABASE_URL;
  process.env.FCCS_DB_SSL = "disable";
} else delete process.env.FCCS_DATABASE_URL;
const preparer: Actor = { id: "a", name: "Preparer", role: "preparer" },
  approver: Actor = { id: "b", name: "Approver", role: "approver" };
const fixtures = sampleFiles();
async function setup() {
  const workspace = "test-" + randomUUID();
  let state = await readWorkspace(workspace);
  async function action(
    actor: Actor,
    action: string,
    body: Record<string, unknown> = {},
  ) {
    const outcome = await act(workspace, actor, action, body, state.revision);
    state = outcome.state;
    return state;
  }
  await action(preparer, "seed_demo");
  return {
    workspace,
    action,
    get state() {
      return state;
    },
  };
}
async function releaseReady() {
  const t = await setup();
  await t.action(preparer, "qualify", {
    reference: "Synthetic test qualification only",
  });
  await t.action(approver, "approve_config");
  await t.action(preparer, "validate");
  await t.action(preparer, "propose_trim");
  await t.action(approver, "approve_correction", {
    proposalId: t.state.proposals[0].id,
  });
  await t.action(preparer, "validate");
  return t;
}
test("a deployed server cannot silently default to demo mode", () => {
  const environment: Record<string, string | undefined> = process.env;
  const mode = environment.FCCS_MODE, env = environment.NODE_ENV;
  try {
    delete process.env.FCCS_MODE;
    environment.NODE_ENV = "production";
    assert.equal(production(), true);
    process.env.FCCS_MODE = "demo";
    assert.equal(production(), false);
  } finally {
    if (mode === undefined) delete process.env.FCCS_MODE; else process.env.FCCS_MODE = mode;
    if (env === undefined) delete environment.NODE_ENV; else environment.NODE_ENV = env;
  }
});

test("upload-first workflow checks files without configuration but cannot release them", async () => {
  const workspace = "intake-" + randomUUID();
  const outcome = await act(workspace, preparer, "automate", { files: [{ kind: "source", name: "input.csv", content: fixtures["source.csv"] }] }, 0);
  assert.equal(publicState(outcome.state).inspection.status, "PASS");
  assert.equal(outcome.state.automation?.status, "BLOCKED");
  assert.equal(outcome.state.runs.length, 0);
  assert.equal(outcome.state.configs.length, 0);
  assert.equal(outcome.state.files[0].content, fixtures["source.csv"]);
  await assert.rejects(() => act(workspace, approver, "release", {}, outcome.state.revision), /configuration is missing/);
});

test("automatic flow reruns after approved correction and compares uploaded Oracle return to the selected release", async () => {
  const t = await setup();
  await t.action(preparer, "qualify", { reference: "Synthetic test qualification only" });
  await t.action(approver, "approve_config");
  await t.action(preparer, "automate");
  assert.notEqual(t.state.automation?.status, "PASS");
  assert.equal(t.state.configs[0].profile.rules.length, 0);
  assert.equal(t.state.runs.length, 1);
  await t.action(preparer, "automate");
  assert.equal(t.state.runs.length, 1, "unchanged inputs reuse the validation");
  await t.action(preparer, "propose_trim");
  await t.action(approver, "approve_correction", { proposalId: t.state.proposals[0].id });
  assert.equal(t.state.automation?.status, "PASS");
  assert.equal(t.state.runs.length, 2);
  assert.deepEqual(gates(t.state), []);
  await t.action(approver, "release");
  await t.action(preparer, "verify_upload", { releaseId: t.state.releases[0].id, kind: "loaded", name: "oracle.csv", content: fixtures["returned-match.csv"] });
  assert.equal(t.state.verifications.at(-1)!.status, "PASS");
  await t.action(preparer, "verify_upload", { releaseId: t.state.releases[0].id, kind: "loaded", name: "oracle.csv", content: fixtures["returned-cent-error.csv"] });
  assert.equal(t.state.verifications.at(-1)!.status, "FAIL");
  assert(t.state.verifications.at(-1)!.findings.some((f) => f.difference === "0.01"));
  assert(verifyAudit(t.state.audit));
});

test("automatic scope never drops an expected entity just because it is missing from uploaded source", async () => {
  const t = await setup();
  const source = fixtures["source.csv"].split("\r\n").filter((line, i) => i === 0 || !line.startsWith("ERP_US02,")).join("\r\n");
  await t.action(preparer, "automate", { files: [{ kind: "source", name: "source-with-error.csv", content: source }] });
  assert.deepEqual(t.state.scope.entities, ["US01", "US02"]);
  assert.notEqual(t.state.automation?.status, "PASS");
  assert(t.state.runs.at(-1)!.findings.some((f) => f.check === "Entity scope" && f.status === "BLOCKED"));
});

test("multi-period sources are inspected separately and cannot reuse an earlier release-ready validation", async () => {
  const t = await releaseReady();
  await t.action(preparer, "automate", { files: [{ kind: "source", name: "december.csv", content: fixtures["source.csv"].replaceAll(",Nov,", ",Dec,").replaceAll("ERP_US", "DEC_US") }] });
  assert.equal(publicState(t.state).inspection.periods.length, 2);
  assert.equal(t.state.automation?.status, "BLOCKED");
  assert.equal(t.state.automation?.runId, undefined);
  assert(gates(t.state).some((g) => /Multiple periods/.test(g)));
  await assert.rejects(() => t.action(approver, "release"), /Multiple periods/);
});

test("automatic batch is atomic and cannot silently replace duplicate names inside one upload", async () => {
  const t = await setup(), revision = t.state.revision;
  await assert.rejects(() => t.action(preparer, "automate", { files: [
    { kind: "source", name: "same.csv", content: fixtures["source.csv"] },
    { kind: "source", name: "same.csv", content: fixtures["source-with-error.csv"] },
  ] }), /different source filenames/);
  assert.equal((await readWorkspace(t.workspace)).revision, revision);
});

test("complete prepare, independent approve, correct, release and cent verification workflow", async () => {
  const t = await releaseReady();
  assert.deepEqual(gates(t.state), []);
  assert.equal(t.state.runs.at(-1)!.status, "PASS");
  const original = t.state.files.find((f) => f.kind === "source" && !f.active)!;
  assert(original.content.includes(" Cash"));
  assert(t.state.files.some((f) => f.parentId === original.id));
  await t.action(approver, "release");
  const release = t.state.releases[0];
  assert.equal(release.output, fixtures["golden-target.csv"]);
  const manifestHashes = release.manifest.files as Record<string, string>;
  for (const [name, digest] of Object.entries(manifestHashes))
    assert.equal(hash(release.artifacts[name]), digest);
  await t.action(preparer, "upload", {
    kind: "returned",
    name: "returned.csv",
    content: fixtures["returned-match.csv"],
  });
  await t.action(preparer, "verify", { releaseId: release.id, kind: "loaded" });
  assert.equal(t.state.verifications.at(-1)!.status, "PASS");
  await t.action(preparer, "upload", {
    kind: "returned",
    name: "returned.csv",
    content: fixtures["returned-cent-error.csv"],
  });
  await t.action(preparer, "verify", { releaseId: release.id, kind: "loaded" });
  assert.equal(t.state.verifications.at(-1)!.status, "FAIL");
  assert(verifyAudit(t.state.audit));
  assert.equal((await readWorkspace(t.workspace)).releases[0].id, release.id);
});
test("release is blocked without approval, qualification or a clean current run", async () => {
  const t = await setup();
  await assert.rejects(
    () => t.action(approver, "release"),
    /Configuration needs independent approval/,
  );
  await t.action(preparer, "qualify", {
    reference: "Synthetic test qualification only",
  });
  await t.action(approver, "approve_config");
  await assert.rejects(() => t.action(approver, "release"), /Run validation/);
  await t.action(preparer, "validate");
  await assert.rejects(() => t.action(approver, "release"), /Resolve every/);
});
test("same-identity approval and role escalation are denied", async () => {
  const t = await setup(),
    admin = { ...preparer, role: "admin" as const };
  await t.action(preparer, "qualify", {
    reference: "Synthetic test qualification only",
  });
  await assert.rejects(
    () => t.action(preparer, "approve_config"),
    /requires the approver/,
  );
  await assert.rejects(
    () => t.action(admin, "approve_config"),
    /different from the configuration author/,
  );
  await t.action(preparer, "validate");
  await t.action(preparer, "propose_trim");
  await assert.rejects(
    () =>
      t.action(admin, "approve_correction", {
        proposalId: t.state.proposals[0].id,
      }),
    /different person/,
  );
  assert.throws(
    () => requireRole({ ...preparer, role: "viewer" }, "prepare"),
    /requires/,
  );
});
test("new source evidence and period changes invalidate release readiness", async () => {
  const t = await releaseReady();
  await t.action(approver, "release");
  await t.action(preparer, "upload", {
    kind: "source",
    name: "source-with-error.csv",
    content: fixtures["source.csv"],
  });
  assert(gates(t.state).some((g) => g.includes("current configuration")));
  await assert.rejects(() => t.action(approver, "release"), /Run validation/);
  await t.action(preparer, "set_scope", {
    scope: { ...t.state.scope, period: "Dec" },
  });
  await t.action(preparer, "validate");
  assert.notEqual(t.state.runs.at(-1)!.status, "PASS");
  assert.equal(t.state.releases.length, 1);
});
test("released output remains immutable and repeat release reuses identity", async () => {
  const t = await releaseReady();
  await t.action(approver, "release");
  const output = t.state.releases[0].output;
  await t.action(approver, "release");
  assert.equal(t.state.releases.length, 1);
  assert.equal(t.state.releases[0].output, output);
});
test("changing the configuration invalidates approval and qualification", async () => {
  const t = await releaseReady();
  const p = structuredClone(t.state.configs[0].profile);
  p.name = "Updated profile";
  await t.action(preparer, "save_config", { profile: p });
  assert.equal(t.state.configs.at(-1)!.approvedBy, undefined);
  assert.equal(t.state.configs.at(-1)!.qualification, undefined);
  assert(gates(t.state).length >= 3);
});
test("optimistic revision lock allows only one concurrent mutation", async () => {
  const t = await setup(),
    revision = t.state.revision;
  const results = await Promise.allSettled([
    act(t.workspace, preparer, "validate", {}, revision),
    act(t.workspace, preparer, "validate", {}, revision),
  ]);
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  assert.equal(results.filter((r) => r.status === "rejected").length, 1);
});
test("stale correction cannot overwrite replacement evidence", async () => {
  const t = await setup();
  await t.action(preparer, "validate");
  await t.action(preparer, "propose_trim");
  await t.action(preparer, "upload", {
    kind: "source",
    name: "source-with-error.csv",
    content: fixtures["source.csv"],
  });
  await assert.rejects(
    () =>
      t.action(approver, "approve_correction", {
        proposalId: t.state.proposals[0].id,
      }),
    /stale/,
  );
});
test("audit tampering is detected", async () => {
  const t = await setup(),
    state = structuredClone(t.state);
  state.audit[0].actor = "forged";
  assert(!verifyAudit(state.audit));
});
test("consolidated results require independently approved expectations", async () => {
  const t = await releaseReady();
  await t.action(approver, "release");
  const releaseId = t.state.releases[0].id;
  for (const kind of ["expected_result", "returned_result"])
    await t.action(preparer, "upload", {
      kind,
      name: kind + ".csv",
      content: fixtures["returned-match.csv"],
    });
  await assert.rejects(
    () => t.action(preparer, "verify", { releaseId, kind: "consolidated" }),
    /independent approval/,
  );
  await t.action(approver, "approve_expected", {
    reference: "Approved independent consolidation calculation ref C-42",
  });
  await t.action(preparer, "verify", { releaseId, kind: "consolidated" });
  assert.equal(t.state.verifications[0].status, "PASS");
});
test("unknown actions and invalid file kinds fail explicitly", async () => {
  const t = await setup();
  await assert.rejects(
    () => t.action(preparer, "magic_pass"),
    /Unknown action/,
  );
  await assert.rejects(() =>
    t.action(preparer, "upload", {
      kind: "anything",
      name: "a.csv",
      content: "x",
    }),
  );
});
test("signed sessions reject tampering and browser demo workspaces are isolated", () => {
  const session = newDemoSession(),
    another = newDemoSession();
  assert.notEqual(session.workspace, another.workspace);
  const encoded = encodeSession(session);
  assert.equal(readSession(encoded)?.actor.id, session.actor.id);
  const [payload, signature] = encoded.split("."),
    changed = Buffer.from(
      JSON.stringify({
        ...session,
        actor: { ...session.actor, role: "admin" },
      }),
    ).toString("base64url");
  assert.equal(readSession(changed + "." + signature), null);
  assert.equal(readSession(encodeSession({ ...session, expires: 1 })), null);
  assert.notEqual(payload, changed);
});
test("production password authentication and password-change session invalidation", async () => {
  const password = "Synthetic-only-test-password-184",
    salt = "a".repeat(32),
    hashed =
      "scrypt:" + salt + ":" + scryptSync(password, salt, 64).toString("hex");
  process.env.FCCS_SESSION_SECRET = "b".repeat(64);
  process.env.FCCS_MODE = "production";
  process.env.FCCS_USERS_JSON = JSON.stringify([
    { ...preparer, passwordHash: hashed },
    { ...approver, passwordHash: hashed },
  ]);
  try {
    await assert.rejects(() => login("a", "wrong"), /Invalid credentials/);
    const session = await login("a", password),
      cookie = encodeSession(session);
    assert.equal(readSession(cookie)?.actor.id, "a");
    process.env.FCCS_USERS_JSON = JSON.stringify([
      {
        ...preparer,
        passwordHash: hashed.slice(0, -1) + (hashed.endsWith("0") ? "1" : "0"),
      },
      { ...approver, passwordHash: hashed },
    ]);
    assert.equal(readSession(cookie), null);
    assert.throws(() => newDemoSession(), /disabled/);
  } finally {
    process.env.FCCS_MODE = "demo";
    delete process.env.FCCS_SESSION_SECRET;
    delete process.env.FCCS_USERS_JSON;
  }
});
after(async () => {
  await closeStore();
});
test("custom rules cannot be approved without genuine positive and negative evidence", async () => {
  const t = await setup(),
    profile = structuredClone(t.state.configs[0].profile);
  profile.rules = [
    {
      id: "cash-equity",
      name: "Cash and equity",
      type: "sum_zero",
      filter: { account: ["Cash", "Equity"] },
      groupBy: ["entity", "currency", "scenario", "year", "period"],
      expected: "0",
      memberDimension: "account",
      member: "",
    },
  ];
  await t.action(preparer, "save_config", { profile });
  await t.action(preparer, "qualify", {
    reference: "Synthetic test qualification only",
  });
  await assert.rejects(
    () => t.action(approver, "approve_config"),
    /custom rule qualification/,
  );
  await assert.rejects(
    () =>
      t.action(preparer, "test_rule", {
        ruleId: "cash-equity",
        passCsv: fixtures["source.csv"],
        failCsv: fixtures["source.csv"],
      }),
    /negative example must FAIL/,
  );
  await t.action(preparer, "test_rule", {
    ruleId: "cash-equity",
    passCsv: fixtures["source.csv"],
    failCsv: fixtures["source.csv"].replace("1000.00", "1000.01"),
  });
  await t.action(approver, "approve_config");
  assert.equal(t.state.configs.at(-1)!.approvedBy, approver.id);
  await assert.rejects(
    () =>
      t.action(preparer, "test_rule", {
        ruleId: "cash-equity",
        passCsv: fixtures["source.csv"],
        failCsv: fixtures["source.csv"],
      }),
    /new configuration version/,
  );
});
