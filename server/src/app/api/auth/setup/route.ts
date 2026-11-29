import { createSession, sessionCookie, setupFirstAdmin } from "@/lib/auth";
import { handle, json, readJson, str } from "@/lib/http";

/** Création du premier compte (admin). Refusée dès qu'un compte existe. */
export const POST = handle(async (req: Request) => {
  const body = await readJson(req);
  const user = await setupFirstAdmin({
    username: str(body.username, "username", { max: 32 }),
    displayName: str(body.displayName, "displayName", { max: 60, optional: true }),
    password: str(body.password, "password", { max: 256 }),
  });
  const token = createSession(user.id, "web");
  return json({ user }, { headers: { "Set-Cookie": sessionCookie(token, req) } });
});
