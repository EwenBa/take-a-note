import { requireAuth } from "@/lib/auth";
import { handle, json, readJson, str } from "@/lib/http";
import { listVersions, restoreVersion } from "@/lib/notes";

type Ctx = { params: Promise<{ id: string }> };

export const GET = handle(async (req: Request, ctx: Ctx) => {
  const { user } = requireAuth(req);
  return json({ versions: listVersions(user.id, (await ctx.params).id) });
});

/** Restaure une version (l'état actuel est gardé dans l'historique). */
export const POST = handle(async (req: Request, ctx: Ctx) => {
  const { user } = requireAuth(req);
  const body = await readJson(req);
  return json({ note: restoreVersion(user.id, (await ctx.params).id, str(body.versionId, "versionId", { max: 64 })) });
});
