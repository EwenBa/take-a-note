import { createSession, login, sessionCookie } from "@/lib/auth";
import { handle, json, readJson, str } from "@/lib/http";

/**
 * Connexion.
 *  - navigateur : cookie de session (30 jours)
 *  - appli Android : { device: { name, appVersion } } → jeton d'appareil renvoyé dans la réponse, révocable
 */
export const POST = handle(async (req: Request) => {
  const body = await readJson<{ username?: unknown; password?: unknown; totp?: unknown; device?: { name?: unknown; appVersion?: unknown } }>(req);
  const user = await login({
    username: str(body.username, "username", { max: 64 }),
    password: str(body.password, "password", { max: 256 }),
    totp: str(body.totp, "totp", { max: 12, optional: true }) || undefined,
  });
  if (body.device) {
    const token = createSession(user.id, "device", {
      deviceName: typeof body.device.name === "string" ? body.device.name.slice(0, 80) : "Android",
      appVersion: Number.isFinite(Number(body.device.appVersion)) ? Number(body.device.appVersion) : null,
    });
    return json({ user, token });
  }
  const token = createSession(user.id, "web");
  return json({ user }, { headers: { "Set-Cookie": sessionCookie(token, req) } });
});
