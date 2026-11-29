import { requireAuth } from "@/lib/auth";
import { handle, json } from "@/lib/http";
import { restoreNote } from "@/lib/notes";

type Ctx = { params: Promise<{ id: string }> };

/** Sort la note de la corbeille. */
export const POST = handle(async (req: Request, ctx: Ctx) => {
  const { user } = requireAuth(req);
  return json({ note: restoreNote(user.id, (await ctx.params).id) });
});
