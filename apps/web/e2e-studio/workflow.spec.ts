import { test, expect } from "@playwright/test";
import type { Page } from "@playwright/test";
import { sampleFiles, sampleProfile } from "../lib/studio/samples";
import { createHash } from 'node:crypto';
const fixtures = sampleFiles();
test("empty login gateway response reports its endpoint and status", async ({ page }) => {
  await page.route("**/api/studio/state", (route) => route.fulfill({ status: 401, json: { detail: "Sign in" } }));
  await page.route("**/api/studio/login", (route) => route.fulfill({ status: 502, body: "" }));
  await page.goto("/");
  await page.getByLabel("User ID", { exact: true }).fill("synthetic");
  await page.getByLabel("Password", { exact: true }).fill("synthetic-test-only");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText("empty response to the /api/studio/login request (HTTP 502)");
});
test("successful login followed by database failure shows workspace recovery, not another password prompt", async ({ page }) => {
  let signedIn = false;
  await page.route("**/api/studio/state", (route) => route.fulfill({ status: signedIn ? 503 : 401, json: { detail: signedIn ? "Database is unreachable." : "Sign in" } }));
  await page.route("**/api/studio/login", (route) => { signedIn = true; return route.fulfill({ json: { ok: true } }); });
  await page.goto("/");
  await page.getByLabel("User ID", { exact: true }).fill("synthetic");
  await page.getByLabel("Password", { exact: true }).fill("synthetic-test-only");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Workspace unavailable", exact: true })).toBeVisible();
  await expect(page.getByRole("main").getByRole("alert")).toHaveText("Database is unreachable.");
  await expect(page.getByLabel("Password", { exact: true })).toHaveCount(0);
});
test("failed workspace load does not invent a demo identity and can recover", async ({ page }) => {
  await page.route("**/api/studio/state", (route) => route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ detail: "Database connection unavailable." }) }));
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Workspace unavailable", exact: true })).toBeVisible();
  await expect(page.getByLabel("Demo identity")).toHaveCount(0);
  await expect(page.getByText("Demonstration workspace", { exact: true })).toHaveCount(0);
  await page.unroute("**/api/studio/state");
  await page.getByRole("button", { name: "Retry connection" }).click();
  await expect(page.getByRole("heading", { name: "Automatic validation", exact: true })).toBeVisible();
});

test("expired security token refreshes the workspace without replaying the action", async ({ page }) => {
  await page.goto("/overview");
  let attempts = 0;
  await page.route("**/api/studio/action", (route) => { attempts++; return route.fulfill({ status: 403, contentType: "application/json", body: JSON.stringify({ detail: "Security token is invalid. Reload this page." }) }); });
  await page.getByRole("button", { name: "Load synthetic example", exact: true }).click();
  await expect(page.getByText("Your session changed. Review the refreshed workspace and try the action again.", { exact: true })).toBeVisible();
  expect(attempts).toBe(1);
});

test("upload-first screen checks real rows before setup, preserves cents and stays usable on mobile", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Automatic validation", exact: true })).toBeVisible();
  await page.getByLabel("Upload and validate CSV files").setInputFiles({ name: "source.csv", mimeType: "text/csv", buffer: Buffer.from(fixtures["source.csv"].replace("1000.00", "1000.01")) });
  await expect(page.getByText("Files saved and checked automatically. Review the results below.", { exact: true })).toBeVisible();
  await expect(page.getByRole("cell", { name: "0.01", exact: true })).toBeVisible();
  await expect(page.getByText("Application configuration is missing.", { exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Load CSV", exact: true })).toHaveCount(0);
  await page.getByLabel("Import application profile", { exact: true }).setInputFiles({ name: "profile.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(sampleProfile())) });
  await expect(page.getByText("Application profile imported as a new version. Qualify and approve it once before releasing files.", { exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Application validation report", exact: true })).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBeTruthy();
  await page.screenshot({ path: "../../reports/automatic-mobile.png", fullPage: true });
  expect(errors).toEqual([]);
});

test("automatic upload, correction recheck, release and returned-cell comparison work without a rule-building step", async ({ page }) => {
  await page.goto("/overview");
  await action(page, "Load synthetic example");
  await nav(page, "Application setup");
  await page.getByLabel("Accepted Oracle job / integration / approval reference").fill("Synthetic test qualification only");
  await action(page, "Qualify output format");
  await role(page, "approver");
  await action(page, "Approve configuration");
  await role(page, "preparer");
  await nav(page, "Automatic validation");
  await action(page, "Check current files");
  await action(page, "Propose safe corrections");
  await role(page, "approver");
  await page.getByRole("button", { name: "Review pending corrections", exact: true }).click();
  await action(page, "Approve and apply");
  await nav(page, "Automatic validation");
  await expect(page.getByRole("button", { name: "Approve and create release", exact: true })).toBeEnabled();
  await action(page, "Approve and create release");
  await expect(page.getByRole("link", { name: "Load CSV", exact: true })).toBeVisible();
  await role(page, "preparer");
  await page.getByLabel("Upload FCCS return and compare").setInputFiles({ name: "returned.csv", mimeType: "text/csv", buffer: Buffer.from(fixtures["returned-cent-error.csv"]) });
  await expect(page.getByText("FCCS return file compared against the selected release, cell by cell.", { exact: true })).toBeVisible();
  await expect(page.getByText("Δ 0.01", { exact: true })).toBeVisible();
  const snapshot = await (await page.request.get("/api/studio/state")).json();
  expect(snapshot.state.verifications.at(-1).status).toBe("FAIL");
  expect(snapshot.state.configs[0].profile.rules).toEqual([]);
  await page.screenshot({ path: "../../reports/automatic-desktop.png", fullPage: true });
});
test('source upload rejects invalid UTF-8 and retains BOM bytes in the evidence hash', async ({ page }) => {
  await page.goto('/files');
  await page.getByLabel('Upload CSV files').setInputFiles({ name: 'invalid.csv', mimeType: 'text/csv', buffer: Buffer.from([255]) });
  await expect(page.getByText('CSV files must use valid UTF-8 encoding. Export the source as UTF-8 CSV.', { exact: true })).toBeVisible();
  const bytes = Buffer.from('\uFEFF' + fixtures['source.csv']);
  await page.getByLabel('Upload CSV files').setInputFiles({ name: 'source-bom.csv', mimeType: 'text/csv', buffer: bytes });
  await expect(page.getByText('Original file saved. Run validation to check it.', { exact: true })).toBeVisible();
  const state = await (await page.request.get('/api/studio/state')).json();
  expect(state.state.files).toHaveLength(1);
  expect(state.state.files[0].hash).toBe(createHash('sha256').update(bytes).digest('hex'));
});
async function role(page: Page, value: "preparer" | "approver") {
  const res = page.waitForResponse(
    (r) => r.url().endsWith("/api/studio/state") && r.status() === 200,
  );
  await page.getByLabel("Demo identity").selectOption("demo-" + value);
  await res;
  await expect(page.getByLabel("Demo identity")).toHaveValue("demo-" + value);
}
async function nav(page: Page, name: string) {
  await page.locator("nav").getByRole("button", { name, exact: false }).click();
}
async function action(page: Page, button: string) {
  const response = page.waitForResponse((r) =>
    r.url().endsWith("/api/studio/action"),
  );
  await page
    .getByRole("main")
    .getByRole("button", { name: button, exact: true })
    .click();
  const result = await response;
  expect(result.status(), await result.text()).toBe(200);
  await expect(page.getByText("Saving and checking evidence…")).toBeHidden();
}
test("complete browser workflow: real errors, correction approval, release and one-cent rejection", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/overview");
  await expect(
    page.getByRole("heading", { name: "Close overview", exact: true }),
  ).toBeVisible();
  await action(page, "Load synthetic example");
  await nav(page, "Application setup");
  await page
    .getByLabel("Accepted Oracle job / integration / approval reference")
    .fill("Synthetic sample qualification only");
  await action(page, "Qualify output format");
  await role(page, "approver");
  await action(page, "Approve configuration");
  await role(page, "preparer");
  await nav(page, "Run validation");
  await action(page, "Run validation");
  await expect(
    page.getByText("Whitespace requires an approved correction.", {
      exact: true,
    }),
  ).toBeVisible();
  await action(page, "Propose automatic corrections");
  await role(page, "approver");
  await nav(page, "Review corrections");
  await expect(page.getByText('" Cash"', { exact: true })).toBeVisible();
  await action(page, "Approve and apply");
  await role(page, "preparer");
  await nav(page, "Run validation");
  await action(page, "Run validation");
  await expect(page.getByText("No findings in this view.")).toBeVisible();
  await role(page, "approver");
  await nav(page, "Release files");
  await action(page, "Approve and create release");
  await expect(
    page.getByRole("link", { name: "Load CSV", exact: true }),
  ).toBeVisible();
  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("link", { name: "Evidence ZIP" }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/\.zip$/);
  await role(page, "preparer");
  await nav(page, "Files & period");
  await page.getByLabel("Evidence type").selectOption("returned");
  await page.getByLabel("Upload CSV files").setInputFiles({
    name: "returned.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(fixtures["returned-match.csv"]),
  });
  await expect(
    page.getByText("Original file saved. Run validation to check it."),
  ).toBeVisible();
  await nav(page, "Verify FCCS results");
  await action(page, "Verify loaded input");
  await expect(
    page
      .locator(".s-panel")
      .filter({
        has: page.getByRole("heading", {
          name: "Loaded input comparison",
          exact: true,
        }),
      })
      .getByText("PASS", { exact: true }),
  ).toBeVisible();
  await nav(page, "Files & period");
  await page.getByLabel("Upload CSV files").setInputFiles({
    name: "returned.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(fixtures["returned-cent-error.csv"]),
  });
  await expect(
    page.getByText("Original file saved. Run validation to check it."),
  ).toBeVisible();
  await nav(page, "Verify FCCS results");
  await action(page, "Verify loaded input");
  await expect(page.getByText("Δ 0.01", { exact: true })).toBeVisible();
  await page.screenshot({
    path: "../../reports/studio-verification.png",
    fullPage: true,
  });
  await page.reload();
  await expect(page.getByText("Δ 0.01", { exact: true })).toBeVisible();
  expect(errors).toEqual([]);
});
test("HTTP rejects cross-origin writes, absent CSRF and retired simulated routes", async ({
  request,
}) => {
  const bootstrap = await request.get("/api/studio/state");
  expect(bootstrap.status()).toBe(200);
  const state = await bootstrap.json();
  const origin = new URL(process.env.E2E_BASE_URL || "http://127.0.0.1:3100")
    .origin;
  const missing = await request.post("/api/studio/action", {
    headers: { Origin: origin },
    data: { action: "seed_demo", revision: 0 },
  });
  expect(missing.status()).toBe(403);
  const foreign = await request.post("/api/studio/action", {
    headers: { Origin: "https://example.invalid", "X-FCCS-CSRF": state.csrf },
    data: { action: "seed_demo", revision: 0 },
  });
  expect(foreign.status()).toBe(403);
  const fake = await request.get("/api/automation/run");
  expect(fake.status()).toBe(410);
  const unknown = await request.post("/api/studio/action", {
    headers: { Origin: origin, "X-FCCS-CSRF": state.csrf },
    data: { action: "make_all_pass", revision: 0 },
  });
  expect(unknown.status()).toBe(404);
});
test("custom rule builder and positive/negative evidence work in the browser", async ({
  page,
}) => {
  await page.goto("/overview");
  await action(page, "Load synthetic example");
  await nav(page, "Optional custom rules");
  await page.getByLabel("Rule ID", { exact: true }).fill("cash-equity");
  await page
    .getByLabel("Rule name", { exact: true })
    .fill("Cash and equity must balance");
  await page
    .getByLabel("Filter JSON (dimension to member list)")
    .fill('{"account":["Cash","Equity"]}');
  await page
    .getByRole("button", { name: "Add rule to draft", exact: true })
    .click();
  await action(page, "Save rule configuration");
  await page
    .getByRole("combobox", { name: "Saved rule", exact: true })
    .selectOption("cash-equity");
  await page
    .getByLabel("Passing example CSV")
    .setInputFiles({
      name: "pass.csv",
      mimeType: "text/csv",
      buffer: Buffer.from(fixtures["source.csv"]),
    });
  await page
    .getByLabel("Failing example CSV")
    .setInputFiles({
      name: "fail.csv",
      mimeType: "text/csv",
      buffer: Buffer.from(fixtures["source.csv"].replace("1000.00", "1000.01")),
    });
  await action(page, "Test both examples");
  await expect(
    page.getByText("Positive and negative rule evidence recorded.", {
      exact: true,
    }),
  ).toBeVisible();
  await nav(page, "Application setup");
  const downloadPromise = page.waitForEvent("download");
  await page
    .getByRole("button", { name: "Download profile JSON", exact: true })
    .click();
  expect((await downloadPromise).suggestedFilename()).toBe("fccs-profile.json");
});
test("mobile layout keeps navigation, files and guide reachable without page overflow", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/overview");
  await expect(
    page.getByRole("button", { name: "Load synthetic example" }),
  ).toBeVisible();
  await action(page, "Load synthetic example");
  await page.getByRole("button", { name: "Open navigation" }).click();
  await nav(page, "Files & period");
  await expect(
    page.getByRole("heading", { name: "Evidence inventory" }),
  ).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth + 1,
    ),
  ).toBeTruthy();
  await page.getByRole("button", { name: "Open navigation" }).click();
  await nav(page, "How to use");
  await expect(
    page.getByRole("heading", { name: "Run your first synthetic close" }),
  ).toBeVisible();
  await page.screenshot({
    path: "../../reports/studio-mobile.png",
    fullPage: true,
  });
});
test("different browser sessions cannot access another workspace evidence", async ({
  browser,
}) => {
  const first = await browser.newContext(),
    second = await browser.newContext();
  const origin = process.env.E2E_BASE_URL || "http://127.0.0.1:3100";
  const a = await (
    await first.request.get(origin + "/api/studio/state")
  ).json();
  const seeded = await first.request.post(origin + "/api/studio/action", {
    headers: { Origin: origin, "X-FCCS-CSRF": a.csrf },
    data: { action: "seed_demo", revision: 0 },
  });
  expect(seeded.status()).toBe(200);
  const data = await seeded.json();
  const b = await (
    await second.request.get(origin + "/api/studio/state")
  ).json();
  expect(b.state.files).toHaveLength(0);
  expect(
    (
      await second.request.get(
        origin + "/api/studio/file/" + data.state.files[0].id,
      )
    ).status(),
  ).toBe(404);
  await first.close();
  await second.close();
});
