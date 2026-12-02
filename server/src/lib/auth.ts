import { createHash, randomBytes } from "node:crypto";
import { hash, verify } from "@node-rs/argon2";
import { isAppOutdated } from "./apk";
import { getDb, newId, nowIso, transaction } from "./db";
import { HttpError, badRequest, forbidden, unauthorized } from "./http";
import { verifyTotp } from "./totp";

export const SESSION_COOKIE = "tan_session";
const WEB_SESSION_DAYS = 30;

export type User = {
  id: string;
  username: string;
  display_name: string;
  is_admin: number;
  disabled: number;
  totp_enabled: number;
  theme: string;
  map_limit: number;
  created_at: string;
};

export type AuthContext = { user: User; sessionId: string; kind: "web" | "device" };

const USER_COLUMNS = "id, username, display_name, is_admin, disabled, totp_enabled, theme, map_limit, created_at";

// ---------- Mots de passe ----------

export async function hashPassword(password: string): Promise<string> {
  return hash(password, { memoryCost: 19_456, timeCost: 2, parallelism: 1 });
}

export async function verifyPassword(stored: string, password: string): Promise<boolean> {
  try {
    return await verify(stored, password);
  } catch {
    return false;
  }
}

export function validateUsername(username: string) {
  if (!/^[a-zA-Z0-9._-]{2,32}$/.test(username)) {
    throw badRequest("Identifiant : 2 à 32 caractères (lettres, chiffres, . _ -)");
  }
}

export function validatePassword(password: string) {
  if (password.length < 8) throw badRequest("Mot de passe : 8 caractères minimum");
  if (password.length > 256) throw badRequest("Mot de passe trop long");
}

// ---------- Jetons de session ----------

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function createSession(
  userId: string,
  kind: "web" | "device",
  opts: { deviceName?: string; appVersion?: number | null } = {},
): string {
  const token = randomBytes(32).toString("base64url");
  const now = new Date();
  const expires =
    kind === "web" ? new Date(now.getTime() + WEB_SESSION_DAYS * 86_400_000).toISOString() : null;
  getDb()
    .prepare(
      `INSERT INTO sessions (id, user_id, kind, device_name, app_version, created_at, last_seen_at, expires_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      hashToken(token),
      userId,
      kind,
      opts.deviceName ?? null,
      opts.appVersion ?? null,
      now.toISOString(),
      now.toISOString(),
      expires,
    );
  return token;
}

export function deleteSession(sessionId: string) {
  getDb().prepare("DELETE FROM sessions WHERE id = ?").run(sessionId);
}

export function sessionCookie(token: string, request: Request): string {
  const secure = new URL(request.url).protocol === "https:" ? "; Secure" : "";
  return `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${WEB_SESSION_DAYS * 86_400}${secure}`;
}

export function clearSessionCookie(): string {
  return `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`;
}

function readToken(request: Request): string | null {
  const auth = request.headers.get("authorization");
  if (auth?.startsWith("Bearer ")) return auth.slice(7).trim();
  const cookie = request.headers.get("cookie") ?? "";
  for (const part of cookie.split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === SESSION_COOKIE) return v.join("=");
  }
  return null;
}

function readAppVersion(request: Request): number | null {
  const raw = request.headers.get("x-app-version");
  if (!raw) return null;
  const n = Number.parseInt(raw, 10);
  return Number.isFinite(n) ? n : null;
}

/** Utilisateur connecté (cookie web ou jeton d'appareil), ou null. */
export function getAuth(request: Request): AuthContext | null {
  const token = readToken(request);
  if (!token) return null;
  const db = getDb();
  const id = hashToken(token);
  const session = db
    .prepare("SELECT id, user_id, kind, expires_at, last_seen_at FROM sessions WHERE id = ?")
    .get(id) as
    | { id: string; user_id: string; kind: "web" | "device"; expires_at: string | null; last_seen_at: string }
    | undefined;
  if (!session) return null;
  if (session.expires_at && session.expires_at < nowIso()) {
    deleteSession(session.id);
    return null;
  }
  const user = db.prepare(`SELECT ${USER_COLUMNS} FROM users WHERE id = ?`).get(session.user_id) as
    | User
    | undefined;
  if (!user || user.disabled) return null;

  // Mise à jour « vu pour la dernière fois » au plus une fois par minute.
  const appVersion = readAppVersion(request);
  if (Date.now() - Date.parse(session.last_seen_at) > 60_000 || appVersion !== null) {
    db.prepare(
      "UPDATE sessions SET last_seen_at = ?, app_version = COALESCE(?, app_version) WHERE id = ?",
    ).run(nowIso(), appVersion, session.id);
  }
  return { user, sessionId: session.id, kind: session.kind };
}

/** Exige une connexion ; bloque aussi une appli Android trop ancienne (MAJ obligatoire). */
export function requireAuth(request: Request): AuthContext {
  const auth = getAuth(request);
  if (!auth) throw unauthorized();
  if (auth.kind === "device" && isAppOutdated(readAppVersion(request))) {
    throw new HttpError(426, "Mise à jour de l'appli obligatoire", "app_outdated");
  }
  return auth;
}

export function requireAdmin(request: Request): AuthContext {
  const auth = requireAuth(request);
  if (!auth.user.is_admin) throw forbidden("Réservé à l'administrateur");
  return auth;
}

// ---------- Comptes ----------

export function countUsers(): number {
  return (getDb().prepare("SELECT COUNT(*) AS n FROM users").get() as { n: number }).n;
}

export async function createUser(input: {
  username: string;
  displayName?: string;
  password: string;
  isAdmin?: boolean;
}): Promise<User> {
  validateUsername(input.username);
  validatePassword(input.password);
  const db = getDb();
  const passwordHash = await hashPassword(input.password);
  const id = newId();
  try {
    db.prepare(
      `INSERT INTO users (id, username, display_name, password_hash, is_admin, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
    ).run(
      id,
      input.username,
      input.displayName?.trim() || input.username,
      passwordHash,
      input.isAdmin ? 1 : 0,
      nowIso(),
    );
  } catch (err) {
    if (String(err).includes("UNIQUE")) throw badRequest("Cet identifiant existe déjà");
    throw err;
  }
  return getUser(id)!;
}

/** Création du tout premier compte : il devient l'admin. Refusé s'il existe déjà un compte. */
export async function setupFirstAdmin(input: { username: string; displayName?: string; password: string }) {
  validateUsername(input.username);
  validatePassword(input.password);
  const passwordHash = await hashPassword(input.password);
  const db = getDb();
  return transaction(db, () => {
    if (countUsers() > 0) throw forbidden("Le compte administrateur existe déjà");
    const id = newId();
    db.prepare(
      `INSERT INTO users (id, username, display_name, password_hash, is_admin, created_at)
       VALUES (?, ?, ?, ?, 1, ?)`,
    ).run(id, input.username, input.displayName?.trim() || input.username, passwordHash, nowIso());
    return getUser(id)!;
  });
}

export function getUser(id: string): User | undefined {
  return getDb().prepare(`SELECT ${USER_COLUMNS} FROM users WHERE id = ?`).get(id) as User | undefined;
}

/** L'admin (1er compte) n'est jamais supprimable ni désactivable. */
export function isProtectedAdmin(userId: string): boolean {
  const first = getDb()
    .prepare("SELECT id FROM users WHERE is_admin = 1 ORDER BY created_at ASC LIMIT 1")
    .get() as { id: string } | undefined;
  return first?.id === userId;
}

// ---------- Connexion ----------

const attempts = new Map<string, { count: number; first: number }>();
const MAX_ATTEMPTS = 8;
const WINDOW_MS = 10 * 60_000;

function checkRateLimit(key: string) {
  const entry = attempts.get(key);
  if (entry && Date.now() - entry.first < WINDOW_MS && entry.count >= MAX_ATTEMPTS) {
    throw new HttpError(429, "Trop de tentatives, réessaie dans quelques minutes", "rate_limited");
  }
}

function recordFailure(key: string) {
  const entry = attempts.get(key);
  if (!entry || Date.now() - entry.first >= WINDOW_MS) attempts.set(key, { count: 1, first: Date.now() });
  else entry.count += 1;
}

export function resetRateLimitForTests() {
  attempts.clear();
}

export async function login(input: { username: string; password: string; totp?: string }): Promise<User> {
  const key = input.username.toLowerCase();
  checkRateLimit(key);
  const row = getDb()
    .prepare("SELECT id, password_hash, disabled, totp_enabled, totp_secret FROM users WHERE username = ?")
    .get(input.username) as
    | { id: string; password_hash: string; disabled: number; totp_enabled: number; totp_secret: string | null }
    | undefined;

  const ok = row ? await verifyPassword(row.password_hash, input.password) : false;
  if (!row || !ok) {
    recordFailure(key);
    throw unauthorized("Identifiant ou mot de passe incorrect");
  }
  if (row.disabled) throw forbidden("Ce compte est désactivé");
  if (row.totp_enabled && row.totp_secret) {
    if (!input.totp) throw new HttpError(401, "Code de double authentification requis", "totp_required");
    if (!verifyTotp(row.totp_secret, input.totp)) {
      recordFailure(key);
      throw new HttpError(401, "Code de double authentification incorrect", "totp_invalid");
    }
  }
  attempts.delete(key);
  return getUser(row.id)!;
}
