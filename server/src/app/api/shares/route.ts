import { requireAuth } from "@/lib/auth";
import { handle, json, readJson, str } from "@/lib/http";
import { addShare, listShareableUsers, listShares } from "@/lib/shares";

/** GET /api/shares?noteId=… ou ?folderId=… → partages + comptes disponibles */
export const GET = handle(async (req: Request) => {
  const { user } = requireAuth(req);
  const p = new URL(req.url).searchParams;
  const target = { noteId: p.get("noteId") || undefined, folderId: p.get("folderId") || undefined };
  return json({ shares: listShares(user.id, target), users: listShareableUsers(user.id) });
});

export const POST = handle(async (req: Request) => {
  const { user } = requireAuth(req);
  const body = await readJson<{ noteId?: string; folderId?: string; username?: unknown; permission?: unknown }>(req);
  const shares = addShare(user.id, {
    noteId: body.noteId,
    folderId: body.folderId,
    username: str(body.username, "username", { max: 64 }),
    permission: str(body.permission, "permission", { max: 10 }),
  });
  return json({ shares });
});
