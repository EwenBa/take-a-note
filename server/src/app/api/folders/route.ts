import { requireAuth } from "@/lib/auth";
import { createFolder, listFolders } from "@/lib/folders";
import { handle, json, readJson } from "@/lib/http";

export const GET = handle(async (req: Request) => json({ folders: listFolders(requireAuth(req).user.id) }));

export const POST = handle(async (req: Request) => {
  const { user } = requireAuth(req);
  const body = await readJson<{ name?: unknown; parentId?: string | null }>(req);
  return json({ folder: createFolder(user.id, { name: body.name, parentId: body.parentId ?? null }) }, { status: 201 });
});
