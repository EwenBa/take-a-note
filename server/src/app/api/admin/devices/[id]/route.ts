import { revokeDevice } from "@/lib/admin";
import { requireAdmin } from "@/lib/auth";
import { handle, json } from "@/lib/http";

type Ctx = { params: Promise<{ id: string }> };

/** Révoque un téléphone (perdu, volé…) : son jeton ne fonctionne plus. */
export const DELETE = handle(async (req: Request, ctx: Ctx) => {
  requireAdmin(req);
  revokeDevice((await ctx.params).id);
  return json({ ok: true });
});
