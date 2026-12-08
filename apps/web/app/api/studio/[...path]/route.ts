import { NextRequest, NextResponse } from "next/server";
import { zipSync, strToU8 } from "fflate";
import { ZodError } from "zod";
import {
  COOKIE,
  encodeSession,
  login,
  newDemoSession,
  readSession,
} from "../../../../lib/studio/auth.ts";
import type { Session } from "../../../../lib/studio/auth.ts";
import { AppError } from "../../../../lib/studio/model.ts";
import { act, publicState } from "../../../../lib/studio/service.ts";
import {
  production,
  readWorkspace,
  usingDatabase,
  verifyAudit,
} from "../../../../lib/studio/store.ts";
import { sampleFiles, sampleProfile } from "../../../../lib/studio/samples.ts";
import { inspectSources } from "../../../../lib/studio/intake.ts";
import { ENGINE_VERSION } from "../../../../lib/studio/engine.ts";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;
type Context = { params: Promise<{ path: string[] }> };
const json = (body: unknown, status = 200) =>
  NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });
function attach(
  response: NextResponse,
  session: Session,
  request: NextRequest,
) {
  response.cookies.set(COOKIE, encodeSession(session), {
    httpOnly: true,
    sameSite: "strict",
    secure: production() || request.nextUrl.protocol === "https:",
    maxAge: 8 * 3600,
    path: "/",
  });
  return response;
}
function errorResponse(error: unknown) {
  if (error instanceof AppError)
    return json({ detail: error.message }, error.status);
  if (error instanceof ZodError)
    return json(
      {
        detail: error.issues
          .slice(0, 8)
          .map((i) => i.path.join(".") + ": " + i.message)
          .join("; "),
      },
      400,
    );
  const code = error && typeof error === "object" && "code" in error ? String(error.code) : "UNKNOWN";
  const connectionErrors: Record<string, string> = {
    ENETUNREACH: "Database network is unreachable. Check the provider connection endpoint and hosting network support.",
    EHOSTUNREACH: "Database host is unreachable. Check the provider connection endpoint.",
    ENOTFOUND: "Database hostname could not be resolved. Check FCCS_DATABASE_URL.",
    ECONNREFUSED: "Database connection was refused. Check the database hostname, port and network access.",
    ETIMEDOUT: "Database connection timed out. Check network access and the database endpoint.",
    "28P01": "Database authentication failed. Check the database username and password in FCCS_DATABASE_URL.",
    "42501": "Database permissions are insufficient. The app needs permission to initialize and access its tables and audit trigger.",
    ERR_INVALID_URL: "FCCS_DATABASE_URL is not a valid connection URL. Use postgresql:// and URL-encode password characters.",
    SELF_SIGNED_CERT_IN_CHAIN: "Database TLS certificate is not trusted. Configure the provider CA using FCCS_DB_CA; keep TLS verification enabled.",
    UNABLE_TO_VERIFY_LEAF_SIGNATURE: "Database TLS certificate could not be verified. Configure the provider CA using FCCS_DB_CA.",
  };
  console.error(
    "FCCS request failed:",
    error instanceof Error ? error.name : "Unknown error", code in connectionErrors ? code : "UNKNOWN",
  );
  if (connectionErrors[code]) return json({ detail: connectionErrors[code], code }, 503);
  return json(
    {
      detail:
        "The request could not be completed. Check the server and database configuration; no success was recorded.",
    },
    500,
  );
}
function download(content: string | Uint8Array, name: string, type: string) {
  return new NextResponse(
    typeof content === "string" ? content : new Uint8Array(content),
    {
      headers: {
        "Content-Type": type,
        "Content-Disposition":
          'attachment; filename="' +
          name.replace(/[^a-zA-Z0-9._-]/g, "_") +
          '"',
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      },
    },
  );
}
export async function GET(request: NextRequest, context: Context) {
  try {
    const path = (await context.params).path.join("/");
    if (path === "health")
      return json({
        status: "ok",
        mode: production() ? "production" : "demo",
        engine: ENGINE_VERSION,
        storage: usingDatabase() ? "postgresql" : "local-demo",
      });
    if (path === "templates")
      return download(
        zipSync(
          Object.fromEntries(
            Object.entries(sampleFiles()).map(([n, c]) => [n, strToU8(c)]),
          ),
        ),
        "FCCS-Synthetic-Samples.zip",
        "application/zip",
      );
    if (path === "profile-template") return json(sampleProfile());
    let session = readSession(request.cookies.get(COOKIE)?.value);
    const created = !session && !production();
    if (created) session = newDemoSession();
    if (!session)
      return json(
        {
          detail: "Sign in to your organisation workspace.",
          authenticationRequired: true,
          mode: "production",
        },
        401,
      );
    const state = await readWorkspace(session.workspace);
    let response: NextResponse;
    if (path === "state")
      response = json({
        state: publicState(state),
        actor: session.actor,
        csrf: session.csrf,
        mode: session.mode,
        storage: usingDatabase() ? "PostgreSQL" : "Local demonstration files",
        auditValid: verifyAudit(state.audit),
      });
    else if (path === "inspection") {
      const config = state.configs.find((c) => c.id === state.activeConfigId);
      response = download(
        JSON.stringify(
          {
            engine: ENGINE_VERSION,
            scope:
              "File inspection only. Application checks and Oracle job results are separate.",
            ...inspectSources(state.files, config?.profile),
          },
          null,
          2,
        ),
        "fccs-file-inspection.json",
        "application/json",
      );
    } else if (path.startsWith("file/")) {
      const file = state.files.find((f) => f.id === path.slice(5));
      if (!file) throw new AppError("File not found", 404);
      response = download(file.content, file.name, "text/csv; charset=utf-8");
    } else if (path.startsWith("release/")) {
      const parts = path.split("/"),
        release = state.releases.find((r) => r.id === parts[1]);
      if (!release) throw new AppError("Release not found", 404);
      if (parts[2] === "csv")
        response = download(
          release.output,
          "fccs-load-" + release.id.slice(0, 8) + ".csv",
          "text/csv; charset=utf-8",
        );
      else
        response = download(
          zipSync(
            Object.fromEntries(
              Object.entries(release.artifacts).map(([n, c]) => [
                n,
                strToU8(c),
              ]),
            ),
          ),
          "fccs-release-" + release.id.slice(0, 8) + ".zip",
          "application/zip",
        );
    } else if (path === "audit")
      response = download(
        JSON.stringify(
          { events: state.audit, valid: verifyAudit(state.audit) },
          null,
          2,
        ),
        "fccs-audit.json",
        "application/json",
      );
    else if (path.startsWith("run/")) {
      const run = state.runs.find((r) => r.id === path.slice(4));
      if (!run) throw new AppError("Run not found", 404);
      response = download(
        JSON.stringify(run, null, 2),
        "validation-" + run.id.slice(0, 8) + ".json",
        "application/json",
      );
    } else if (path.startsWith("verification/")) {
      const v = state.verifications.find((v) => v.id === path.slice(13));
      if (!v) throw new AppError("Verification not found", 404);
      response = download(
        JSON.stringify(v, null, 2),
        "verification-" + v.id.slice(0, 8) + ".json",
        "application/json",
      );
    } else throw new AppError("Unknown endpoint", 404);
    return created ? attach(response, session, request) : response;
  } catch (e) {
    return errorResponse(e);
  }
}
async function readBody(
  request: NextRequest,
): Promise<Record<string, unknown>> {
  if (!request.headers.get("content-type")?.startsWith("application/json"))
    throw new AppError("Use application/json", 415);
  const reader = request.body?.getReader();
  if (!reader) throw new AppError("Missing request body");
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > 5 * 1024 * 1024) {
      await reader.cancel();
      throw new AppError("Request exceeds 5 MB", 413);
    }
    chunks.push(value);
  }
  try {
    const data = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    if (!data || typeof data !== "object" || Array.isArray(data))
      throw new Error();
    return data;
  } catch {
    throw new AppError("Invalid JSON request");
  }
}
export async function POST(request: NextRequest, context: Context) {
  try {
    const path = (await context.params).path.join("/");
    const configuredOrigin = process.env.FCCS_PUBLIC_ORIGIN?.replace(/\/$/, "");
    if (
      production() &&
      (!configuredOrigin || !configuredOrigin.startsWith("https://"))
    )
      throw new AppError(
        "Set FCCS_PUBLIC_ORIGIN to the exact HTTPS application origin.",
        503,
      );
    const expectedOrigin = configuredOrigin || request.nextUrl.origin;
    if (request.headers.get("origin") !== expectedOrigin)
      throw new AppError("Request origin is not allowed.", 403);
    const body = await readBody(request);
    let session = readSession(request.cookies.get(COOKIE)?.value);
    if (path === "login") {
      session = await login(body.id as string, body.password as string);
      return attach(json({ ok: true }), session, request);
    }
    if (!session)
      throw new AppError(
        "Your session expired. Reload and sign in again.",
        401,
      );
    if (request.headers.get("x-fccs-csrf") !== session.csrf)
      throw new AppError("Security token is invalid. Reload this page.", 403);
    if (path === "logout") {
      const response = json({ ok: true });
      response.cookies.set(COOKIE, "", {
        maxAge: 0,
        path: "/",
        httpOnly: true,
        sameSite: "strict",
        secure: production(),
      });
      return response;
    }
    if (path === "demo-role")
      return attach(
        json({ ok: true }),
        newDemoSession(String(body.actorId), session),
        request,
      );
    if (path !== "action") throw new AppError("Unknown endpoint", 404);
    const outcome = await act(
      session.workspace,
      session.actor,
      String(body.action),
      body,
      body.revision as number,
    );
    return json({
      state: publicState(outcome.state),
      result: outcome.result,
      auditValid: verifyAudit(outcome.state.audit),
    });
  } catch (e) {
    return errorResponse(e);
  }
}
