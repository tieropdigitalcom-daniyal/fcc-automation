import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import pg from "pg";
import { hash } from "./engine.ts";
import { AppError, emptyWorkspace } from "./model.ts";
import type { Actor, AuditEvent, Workspace } from "./model.ts";
const globals = globalThis as typeof globalThis & {
  fccsPool?: pg.Pool;
  fccsLocks?: Map<string, Promise<unknown>>;
  fccsMigration?: Promise<unknown>;
};
export function production() {
  const mode = process.env.FCCS_MODE;
  if (mode && !["demo", "production"].includes(mode))
    throw new AppError("FCCS_MODE must be demo or production.", 503);
  // A deployed Next.js server must not silently expose a demonstration workspace.
  // Local launchers and synthetic CI explicitly set FCCS_MODE=demo.
  return (
    mode === "production" || (!mode && process.env.NODE_ENV === "production")
  );
}
export const usingDatabase = () => Boolean(process.env.FCCS_DATABASE_URL);
function pool() {
  if (!globals.fccsPool) {
    const connectionString = process.env.FCCS_DATABASE_URL;
    if (!connectionString)
      throw new AppError("Set FCCS_DATABASE_URL for production storage.", 503);
    const url = new URL(connectionString);
    // TLS options are configured here, not silently overridden by URL query parameters.
    for (const k of ["sslmode", "sslcert", "sslkey", "sslrootcert"])
      url.searchParams.delete(k);
    globals.fccsPool = new pg.Pool({
      connectionString: url.toString(),
      max: 5,
      idleTimeoutMillis: 30000,
      connectionTimeoutMillis: 10000,
      ssl:
        process.env.FCCS_DB_SSL === "disable"
          ? false
          : {
              rejectUnauthorized: true,
              ...(process.env.FCCS_DB_CA
                ? { ca: process.env.FCCS_DB_CA.replaceAll("\\n", "\n") }
                : {}),
            },
    });
  }
  return globals.fccsPool;
}
export async function migrate() {
  if (!globals.fccsMigration)
    globals.fccsMigration = pool()
      .query(
        `
    CREATE TABLE IF NOT EXISTS fccs_file_workspaces (id text PRIMARY KEY, state jsonb NOT NULL, updated_at timestamptz NOT NULL DEFAULT now());
    CREATE TABLE IF NOT EXISTS fccs_file_audit (workspace_id text NOT NULL, seq integer NOT NULL, event jsonb NOT NULL, PRIMARY KEY(workspace_id, seq));
    CREATE OR REPLACE FUNCTION fccs_file_audit_immutable() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'FCCS audit is append-only'; END $$;
    DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'fccs_file_audit_no_update') THEN CREATE TRIGGER fccs_file_audit_no_update BEFORE UPDATE OR DELETE ON fccs_file_audit FOR EACH ROW EXECUTE FUNCTION fccs_file_audit_immutable(); END IF; END $$;
  `,
      )
      .catch((e) => {
        globals.fccsMigration = undefined;
        throw e;
      });
  await globals.fccsMigration;
}
function location(id: string) {
  if (!/^[a-zA-Z0-9_-]{1,80}$/.test(id))
    throw new AppError("Invalid workspace identifier");
  return path.join(
    path.resolve(process.env.FCCS_DATA_DIR || ".fccs-data"),
    id + ".json",
  );
}
export async function readWorkspace(id: string): Promise<Workspace> {
  if (production() && !usingDatabase())
    throw new AppError(
      "Production requires durable PostgreSQL storage. Set FCCS_DATABASE_URL.",
      503,
    );
  if (usingDatabase()) {
    await migrate();
    const r = await pool().query(
      "SELECT state FROM fccs_file_workspaces WHERE id=$1",
      [id],
    );
    return r.rows[0]?.state || emptyWorkspace();
  }
  try {
    return JSON.parse(await readFile(location(id), "utf8"));
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return emptyWorkspace();
    throw e;
  }
}
export function verifyAudit(events: AuditEvent[]): boolean {
  let previous = "GENESIS";
  return events.every((event, i) => {
    const { hash: digest, ...base } = event;
    const valid =
      base.seq === i + 1 && base.previous === previous && hash(base) === digest;
    previous = digest;
    return valid;
  });
}
export async function transact<T>(
  id: string,
  actor: Actor,
  action: string,
  revision: number,
  mutate: (state: Workspace) => { result: T; detail: Record<string, unknown> },
): Promise<{ result: T; state: Workspace }> {
  const apply = (state: Workspace) => {
    if (!verifyAudit(state.audit))
      throw new AppError(
        "Audit integrity failed. Restore from a trusted backup and investigate.",
        409,
      );
    if (state.revision !== revision)
      throw new AppError(
        "Workspace changed in another tab. Refresh before trying again.",
        409,
      );
    if (
      state.audit.length >= 2000 ||
      state.files.length >= 150 ||
      state.runs.length >= 100
    )
      throw new AppError(
        "Workspace retention limit reached. Export evidence and start a new workspace with an administrator.",
        409,
      );
    const { result, detail } = mutate(state);
    const base = {
      seq: state.audit.length + 1,
      at: new Date().toISOString(),
      actor: actor.id,
      action,
      detail,
      previous: state.audit.at(-1)?.hash || "GENESIS",
    };
    state.audit.push({ ...base, hash: hash(base) });
    state.revision++;
    if (Buffer.byteLength(JSON.stringify(state)) > 40 * 1024 * 1024)
      throw new AppError(
        "Workspace storage limit is 40 MB. Export evidence and begin a new workspace.",
      );
    return { result, state };
  };
  if (production() && !usingDatabase())
    throw new AppError("Production requires PostgreSQL.", 503);
  if (usingDatabase()) {
    await migrate();
    const client = await pool().connect();
    try {
      await client.query("BEGIN");
      await client.query(
        "INSERT INTO fccs_file_workspaces(id,state) VALUES($1,$2::jsonb) ON CONFLICT DO NOTHING",
        [id, JSON.stringify(emptyWorkspace())],
      );
      const r = await client.query(
        "SELECT state FROM fccs_file_workspaces WHERE id=$1 FOR UPDATE",
        [id],
      );
      const outcome = apply(r.rows[0].state);
      await client.query(
        "UPDATE fccs_file_workspaces SET state=$2::jsonb, updated_at=now() WHERE id=$1",
        [id, JSON.stringify(outcome.state)],
      );
      const event = outcome.state.audit.at(-1)!;
      await client.query(
        "INSERT INTO fccs_file_audit(workspace_id,seq,event) VALUES($1,$2,$3::jsonb)",
        [id, event.seq, JSON.stringify(event)],
      );
      await client.query("COMMIT");
      return outcome;
    } catch (e) {
      await client.query("ROLLBACK");
      throw e;
    } finally {
      client.release();
    }
  }
  globals.fccsLocks ||= new Map();
  const previous = globals.fccsLocks.get(id) || Promise.resolve();
  const task = previous
    .catch(() => undefined)
    .then(async () => {
      const outcome = apply(await readWorkspace(id)),
        target = location(id);
      await mkdir(path.dirname(target), { recursive: true });
      const temporary = target + "." + randomUUID() + ".tmp";
      await writeFile(temporary, JSON.stringify(outcome.state), {
        mode: 0o600,
      });
      await rename(temporary, target);
      return outcome;
    });
  globals.fccsLocks.set(id, task);
  try {
    return await task;
  } finally {
    if (globals.fccsLocks.get(id) === task) globals.fccsLocks.delete(id);
  }
}
export async function closeStore() {
  await globals.fccsPool?.end();
  globals.fccsPool = undefined;
  globals.fccsMigration = undefined;
}
