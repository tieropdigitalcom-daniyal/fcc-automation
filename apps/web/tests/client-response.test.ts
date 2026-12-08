import test from "node:test";
import assert from "node:assert/strict";
import { readApiResponse } from "../lib/studio/client-response.ts";

test("empty gateway and success responses retain endpoint/status and never become success", async () => {
  for (const status of [200, 502, 503, 504]) {
    await assert.rejects(() => readApiResponse(new Response("", { status }), "login"), new RegExp(`empty response.*login request.*HTTP ${status}`));
  }
});
test("proxy HTML and truncated JSON are not displayed as application errors or accepted", async () => {
  for (const body of ['<html>private proxy details</html>', '{"ok":', 'null', '[]']) {
    await assert.rejects(() => readApiResponse(new Response(body, { status: 502 }), "state"), (e: Error) => /state request \(HTTP 502\)/.test(e.message) && !e.message.includes("private proxy details"));
  }
});
test("valid success and application-error JSON are preserved", async () => {
  assert.deepEqual(await readApiResponse(new Response('{"ok":true}'), "login"), { ok: true });
  assert.deepEqual(await readApiResponse(new Response('{"detail":"Invalid credentials."}', { status: 401 }), "login"), { detail: "Invalid credentials." });
});
