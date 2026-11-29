import { adminUpdateUser, listUsersForAdmin } from "@/lib/admin";
import { requireAdmin } from "@/lib/auth";
import { handle, json, readJson } from "@/lib/http";

type Ctx = { params: Promise<{ id: string }> };

/** { disabled: bool } · { password } (réinitialisation) · { displayName } */
export const PATCH = handle(async (req: Request, ctx: Ctx) => {
  requireAdmin(req);
  const body = await readJson<{ disabled?: boolean; password?: string; displayName?: string }>(req);
  await adminUpdateUser((await ctx.params).id, {
    disabled: typeof body.disabled === "boolean" ? body.disabled : undefined,
    password: typeof body.password === "string" ? body.password : undefined,
    displayName: typeof body.displayName === "string" ? body.displayName : undefined,
  });
  return json({ users: listUsersForAdmin() });
});
