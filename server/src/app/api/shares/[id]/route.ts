import { requireAuth } from "@/lib/auth";
import { handle, json } from "@/lib/http";
import { removeShare } from "@/lib/shares";

type Ctx = { params: Promise<{ id: string }> };

export const DELETE = handle(async (req: Request, ctx: Ctx) => {
  removeShare(requireAuth(req).user.id, (await ctx.params).id);
  return json({ ok: true });
});
