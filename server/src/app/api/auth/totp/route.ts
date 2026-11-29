import QRCode from "qrcode";
import { requireAuth, verifyPassword } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { badRequest, handle, json, readJson, str } from "@/lib/http";
import { generateTotpSecret, totpUri, verifyTotp } from "@/lib/totp";

/** Étape 1 : génère un secret (pas encore actif) + QR code à scanner. */
export const GET = handle(async (req: Request) => {
  const { user } = requireAuth(req);
  if (user.totp_enabled) throw badRequest("La double authentification est déjà active");
  const secret = generateTotpSecret();
  getDb().prepare("UPDATE users SET totp_secret = ? WHERE id = ?").run(secret, user.id);
  const uri = totpUri(secret, user.username);
  return json({ secret, uri, qr: await QRCode.toDataURL(uri, { margin: 1, width: 220 }) });
});

/** Étape 2 : active la 2FA après vérification d'un premier code. */
export const POST = handle(async (req: Request) => {
  const { user } = requireAuth(req);
  const body = await readJson(req);
  const row = getDb().prepare("SELECT totp_secret FROM users WHERE id = ?").get(user.id) as { totp_secret: string | null };
  if (!row.totp_secret) throw badRequest("Commence par générer un QR code");
  if (!verifyTotp(row.totp_secret, str(body.code, "code", { max: 12 }))) throw badRequest("Code incorrect");
  getDb().prepare("UPDATE users SET totp_enabled = 1 WHERE id = ?").run(user.id);
  return json({ ok: true });
});

/** Désactivation (mot de passe exigé). */
export const DELETE = handle(async (req: Request) => {
  const { user } = requireAuth(req);
  const body = await readJson(req);
  const row = getDb().prepare("SELECT password_hash FROM users WHERE id = ?").get(user.id) as { password_hash: string };
  if (!(await verifyPassword(row.password_hash, str(body.password, "password", { max: 256 })))) {
    throw badRequest("Mot de passe incorrect");
  }
  getDb().prepare("UPDATE users SET totp_enabled = 0, totp_secret = NULL WHERE id = ?").run(user.id);
  return json({ ok: true });
});
