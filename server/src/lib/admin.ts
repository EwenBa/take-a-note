import { statSync } from "node:fs";
import { getApkInfo } from "./apk";
import { createUser, hashPassword, isProtectedAdmin, validatePassword } from "./auth";
import { getPaths } from "./config";
import { getDb } from "./db";
import { getVersion } from "./health";
import { badRequest, forbidden, notFound } from "./http";

export function listUsersForAdmin() {
  const db = getDb();
  const users = db
    .prepare(
      `SELECT u.id, u.username, u.display_name AS displayName, u.is_admin AS isAdmin, u.disabled, u.totp_enabled AS totpEnabled,
              u.created_at AS createdAt,
              (SELECT COUNT(*) FROM notes n WHERE n.owner_id = u.id AND n.deleted_at IS NULL) AS notes,
              (SELECT COALESCE(SUM(size), 0) FROM files f WHERE f.owner_id = u.id) AS bytes,
              (SELECT MAX(last_seen_at) FROM sessions s WHERE s.user_id = u.id) AS lastSeen
       FROM users u ORDER BY u.created_at`,
    )
    .all() as Record<string, unknown>[];
  return users.map((u) => ({
    ...u,
    isAdmin: !!u.isAdmin,
    disabled: !!u.disabled,
    totpEnabled: !!u.totpEnabled,
    protected: isProtectedAdmin(String(u.id)),
  }));
}

export async function adminCreateUser(input: { username: string; displayName?: string; password: string }) {
  return createUser(input);
}

export async function adminUpdateUser(id: string, input: { disabled?: boolean; password?: string; displayName?: string }) {
  const db = getDb();
  const user = db.prepare("SELECT id FROM users WHERE id = ?").get(id);
  if (!user) throw notFound("Compte introuvable");
  if (input.disabled !== undefined) {
    if (input.disabled && isProtectedAdmin(id)) throw forbidden("Le compte administrateur ne peut pas être désactivé");
    db.prepare("UPDATE users SET disabled = ? WHERE id = ?").run(input.disabled ? 1 : 0, id);
    // Désactivé : toutes ses sessions sont coupées. Ses données sont gardées (tout revient à la réactivation).
    if (input.disabled) db.prepare("DELETE FROM sessions WHERE user_id = ?").run(id);
  }
  if (input.password !== undefined) {
    validatePassword(input.password);
    db.prepare("UPDATE users SET password_hash = ? WHERE id = ?").run(await hashPassword(input.password), id);
    db.prepare("DELETE FROM sessions WHERE user_id = ?").run(id);
  }
  if (input.displayName !== undefined) {
    if (!input.displayName.trim()) throw badRequest("Nom affiché requis");
    db.prepare("UPDATE users SET display_name = ? WHERE id = ?").run(input.displayName.trim().slice(0, 60), id);
  }
}

function fileSize(file: string): number {
  try {
    return statSync(file).size;
  } catch {
    return 0;
  }
}

export function adminStats() {
  const db = getDb();
  const paths = getPaths();
  const uploads = (db.prepare("SELECT COALESCE(SUM(size), 0) AS n FROM files").get() as { n: number }).n;
  const database = fileSize(paths.database) + fileSize(`${paths.database}-wal`);
  const apk = getApkInfo();
  const outdatedDevices = apk.versionCode
    ? (db.prepare("SELECT COUNT(*) AS n FROM sessions WHERE kind = 'device' AND app_version IS NOT NULL AND app_version < ?").get(apk.versionCode) as { n: number }).n
    : 0;
  return {
    serverVersion: getVersion(),
    apk: { available: apk.available, versionCode: apk.versionCode, versionName: apk.versionName },
    outdatedDevices,
    disk: { database, uploads, total: database + uploads },
    counts: {
      users: (db.prepare("SELECT COUNT(*) AS n FROM users").get() as { n: number }).n,
      notes: (db.prepare("SELECT COUNT(*) AS n FROM notes WHERE deleted_at IS NULL").get() as { n: number }).n,
    },
  };
}

export function listDevices(userId?: string) {
  return getDb()
    .prepare(
      `SELECT s.id, s.user_id AS userId, u.display_name AS userName, s.device_name AS deviceName, s.app_version AS appVersion,
              s.created_at AS createdAt, s.last_seen_at AS lastSeen
       FROM sessions s JOIN users u ON u.id = s.user_id
       WHERE s.kind = 'device' ${userId ? "AND s.user_id = ?" : ""} ORDER BY s.last_seen_at DESC`,
    )
    .all(...(userId ? [userId] : []));
}

export function revokeDevice(sessionId: string, userId?: string) {
  const res = getDb()
    .prepare(`DELETE FROM sessions WHERE id = ? AND kind = 'device' ${userId ? "AND user_id = ?" : ""}`)
    .run(...(userId ? [sessionId, userId] : [sessionId]));
  if (!res.changes) throw notFound("Appareil introuvable");
}
