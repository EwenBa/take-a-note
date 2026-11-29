import { revokeDevice } from "@/lib/admin";
import { requireAuth } from "@/lib/auth";
import { handle, json } from "@/lib/http";

type Ctx = { params: Promise<{ id: string }> };

export const DELETE = handle(async (req: Request, ctx: Ctx) => {
  const { user } = requireAuth(req);
  revokeDevice((await ctx.params).id, user.id);
  return json({ ok: true });
});
