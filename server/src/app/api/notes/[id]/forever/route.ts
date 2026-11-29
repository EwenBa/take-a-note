import { requireAuth } from "@/lib/auth";
import { handle, json } from "@/lib/http";
import { deleteForever } from "@/lib/notes";

type Ctx = { params: Promise<{ id: string }> };

/** Suppression définitive d'une note déjà dans la corbeille. */
export const DELETE = handle(async (req: Request, ctx: Ctx) => {
  const { user } = requireAuth(req);
  deleteForever(user.id, (await ctx.params).id);
  return json({ ok: true });
});
