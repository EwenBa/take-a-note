import { adminCreateUser, listUsersForAdmin } from "@/lib/admin";
import { requireAdmin } from "@/lib/auth";
import { handle, json, readJson, str } from "@/lib/http";

export const GET = handle(async (req: Request) => {
  requireAdmin(req);
  return json({ users: listUsersForAdmin() });
});

/** Seul l'admin crée les comptes (pas d'inscription libre). */
export const POST = handle(async (req: Request) => {
  requireAdmin(req);
  const body = await readJson(req);
  await adminCreateUser({
    username: str(body.username, "username", { max: 32 }),
    displayName: str(body.displayName, "displayName", { max: 60, optional: true }),
    password: str(body.password, "password", { max: 256 }),
  });
  return json({ users: listUsersForAdmin() }, { status: 201 });
});
