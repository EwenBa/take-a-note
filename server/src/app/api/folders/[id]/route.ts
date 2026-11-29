import { requireAuth } from "@/lib/auth";
import { deleteFolder, updateFolder } from "@/lib/folders";
import { handle, json, readJson } from "@/lib/http";

type Ctx = { params: Promise<{ id: string }> };

export const PATCH = handle(async (req: Request, ctx: Ctx) => {
  const { user } = requireAuth(req);
  const body = await readJson<{ name?: unknown; parentId?: string | null }>(req);
  updateFolder(user.id, (await ctx.params).id, body);
  return json({ ok: true });
});

/** Supprime le dossier et met ses notes à la corbeille. */
export const DELETE = handle(async (req: Request, ctx: Ctx) => {
  const { user } = requireAuth(req);
  deleteFolder(user.id, (await ctx.params).id);
  return json({ ok: true });
});
