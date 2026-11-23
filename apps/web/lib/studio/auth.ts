import {
  createHmac,
  randomBytes,
  scrypt as scryptCallback,
  timingSafeEqual,
} from "node:crypto";
import { promisify } from "node:util";
import { AppError } from "./model.ts";
import type { Actor } from "./model.ts";
import { production } from "./store.ts";
const scrypt = promisify(scryptCallback);
export const COOKIE = "fccs_file_session";
const globals = globalThis as typeof globalThis & {
  fccsDemoSecret?: string;
  fccsAttempts?: Map<string, { count: number; since: number }>;
};
type User = Actor & { passwordHash: string };
export type Session = {
  actor: Actor;
  workspace: string;
  csrf: string;
  expires: number;
  mode: "demo" | "production";
  fingerprint: string;
};
export const demoActors: Actor[] = [
  { id: "demo-preparer", name: "Demo preparer", role: "preparer" },
  { id: "demo-approver", name: "Demo approver", role: "approver" },
];
function secret(): string {
  const configured = process.env.FCCS_SESSION_SECRET;
  if (configured && configured.length >= 32) return configured;
  if (production())
    throw new AppError(
      "Set FCCS_SESSION_SECRET to at least 32 random characters.",
      503,
    );
  globals.fccsDemoSecret ||= randomBytes(48).toString("base64url");
  return globals.fccsDemoSecret;
}
function users(): User[] {
  let data: unknown;
  try {
    data = JSON.parse(process.env.FCCS_USERS_JSON || "[]");
  } catch {
    throw new AppError("FCCS_USERS_JSON is not valid JSON.", 503);
  }
  if (!Array.isArray(data) || data.length < 2 || data.length > 100)
    throw new AppError(
      "Configure at least two production users for separate preparation and approval.",
      503,
    );
  const ids = new Set<string>();
  for (const u of data) {
    if (
      !u ||
      typeof u.id !== "string" ||
      !/^[a-zA-Z0-9@._-]{1,120}$/.test(u.id) ||
      typeof u.name !== "string" ||
      !["preparer", "approver", "admin", "viewer"].includes(u.role) ||
      typeof u.passwordHash !== "string" ||
      !/^scrypt:[0-9a-f]{32}:[0-9a-f]{128}$/.test(u.passwordHash) ||
      ids.has(u.id)
    )
      throw new AppError("Invalid production user configuration.", 503);
    ids.add(u.id);
  }
  if (
    !data.some((u) => ["approver", "admin"].includes(u.role)) ||
    !data.some((u) => ["preparer", "admin"].includes(u.role))
  )
    throw new AppError("Configure both preparation and approval roles.", 503);
  return data as User[];
}
const fingerprint = (user: User) =>
  createHmac("sha256", secret()).update(user.passwordHash).digest("hex");
export function encodeSession(session: Session) {
  const payload = Buffer.from(JSON.stringify(session)).toString("base64url");
  return (
    payload +
    "." +
    createHmac("sha256", secret()).update(payload).digest("base64url")
  );
}
export function readSession(cookie: string | undefined): Session | null {
  if (!cookie || cookie.length > 4096) return null;
  try {
    const [payload, signature, extra] = cookie.split(".");
    if (!payload || !signature || extra) return null;
    const expected = createHmac("sha256", secret()).update(payload).digest(),
      actual = Buffer.from(signature, "base64url");
    if (expected.length !== actual.length || !timingSafeEqual(expected, actual))
      return null;
    const session = JSON.parse(
      Buffer.from(payload, "base64url").toString(),
    ) as Session;
    if (
      session.expires <= Date.now() ||
      session.mode !== (production() ? "production" : "demo")
    )
      return null;
    if (production()) {
      const user = users().find((u) => u.id === session.actor.id);
      if (
        !user ||
        user.role !== session.actor.role ||
        fingerprint(user) !== session.fingerprint ||
        session.workspace !== workspaceId()
      )
        return null;
    }
    return session;
  } catch {
    return null;
  }
}
function workspaceId() {
  const id = process.env.FCCS_WORKSPACE_ID || "organisation";
  if (!/^[a-zA-Z0-9_-]{1,80}$/.test(id))
    throw new AppError("Invalid FCCS_WORKSPACE_ID.", 503);
  return id;
}
export function newDemoSession(
  actorId = "demo-preparer",
  previous?: Session | null,
): Session {
  if (production()) throw new AppError("Demo sign-in is disabled.", 403);
  const actor = demoActors.find((a) => a.id === actorId);
  if (!actor) throw new AppError("Unknown demo role");
  return {
    actor,
    workspace: previous?.workspace || "demo-" + randomBytes(18).toString("hex"),
    csrf: randomBytes(24).toString("hex"),
    expires: Date.now() + 8 * 3600000,
    mode: "demo",
    fingerprint: "demo",
  };
}
export async function login(id: string, password: string): Promise<Session> {
  if (!production())
    throw new AppError("Use demo role selection in demonstration mode.");
  secret();
  users();
  if (
    typeof id !== "string" ||
    id.length > 120 ||
    typeof password !== "string" ||
    password.length > 1024
  )
    throw new AppError("Invalid credentials.", 401);
  globals.fccsAttempts ||= new Map();
  const now = Date.now(),
    attempts = globals.fccsAttempts;
  for (const [k, v] of attempts)
    if (now - v.since > 15 * 60000) attempts.delete(k);
  const key = id.toLowerCase(),
    attempt = attempts.get(key) || { count: 0, since: now };
  if (attempt.count >= 10 || attempts.size >= 1000)
    throw new AppError(
      "Too many sign-in attempts. Try again in 15 minutes.",
      429,
    );
  attempt.count++;
  attempts.set(key, attempt);
  const user = users().find((u) => u.id === id),
    encoded =
      user?.passwordHash || "scrypt:" + "0".repeat(32) + ":" + "0".repeat(128);
  const [, salt, expectedHex] = encoded.split(":");
  const actual = (await scrypt(password, salt, 64)) as Buffer,
    expected = Buffer.from(expectedHex, "hex");
  if (!user || !timingSafeEqual(actual, expected))
    throw new AppError("Invalid credentials.", 401);
  attempts.delete(key);
  return {
    actor: { id: user.id, name: user.name, role: user.role },
    workspace: workspaceId(),
    csrf: randomBytes(24).toString("hex"),
    expires: now + 8 * 3600000,
    mode: "production",
    fingerprint: fingerprint(user),
  };
}
export function requireRole(actor: Actor, role: "prepare" | "approve") {
  if (
    !(
      role === "prepare" ? ["preparer", "admin"] : ["approver", "admin"]
    ).includes(actor.role)
  )
    throw new AppError(
      "This action requires the " +
        (role === "prepare" ? "preparer" : "approver") +
        " role.",
      403,
    );
}
