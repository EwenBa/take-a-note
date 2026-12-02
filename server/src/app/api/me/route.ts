import { getUser, hashPassword, requireAuth, validatePassword, verifyPassword } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { badRequest, handle, json, readJson } from "@/lib/http";

export const GET = handle(async (req: Request) => json({ user: requireAuth(req).user }));

/** Profil : nom affiché, thème (auto/light/dark), limite de la carte, changement de mot de passe. */
export const PATCH = handle(async (req: Request) => {
  const { user, sessionId } = requireAuth(req);
  const body = await readJson<{ displayName?: string; theme?: string; mapLimit?: number; currentPassword?: string; newPassword?: string }>(req);
  const db = getDb();
  if (body.displayName !== undefined) {
    if (typeof body.displayName !== "string" || !body.displayName.trim()) throw badRequest("Nom affiché requis");
    db.prepare("UPDATE users SET display_name = ? WHERE id = ?").run(body.displayName.trim().slice(0, 60), user.id);
  }
  if (body.theme !== undefined) {
    if (!["auto", "light", "dark"].includes(body.theme)) throw badRequest("Thème : auto, light ou dark");
    db.prepare("UPDATE users SET theme = ? WHERE id = ?").run(body.theme, user.id);
  }
  if (body.mapLimit !== undefined) {
    const n = Number(body.mapLimit);
    if (!Number.isInteger(n) || n < 10 || n > 5000) throw badRequest("Limite de la carte : entre 10 et 5000 notes");
    db.prepare("UPDATE users SET map_limit = ? WHERE id = ?").run(n, user.id);
  }
  if (body.newPassword !== undefined) {
    const row = db.prepare("SELECT password_hash FROM users WHERE id = ?").get(user.id) as { password_hash: string };
    if (!(await verifyPassword(row.password_hash, String(body.currentPassword ?? "")))) {
      throw badRequest("Mot de passe actuel incorrect");
    }
    validatePassword(String(body.newPassword));
    db.prepare("UPDATE users SET password_hash = ? WHERE id = ?").run(await hashPassword(String(body.newPassword)), user.id);
    // Les autres sessions sont coupées, celle-ci reste ouverte.
    db.prepare("DELETE FROM sessions WHERE user_id = ? AND id <> ?").run(user.id, sessionId);
  }
  return json({ user: getUser(user.id) });
});
