import { requireAuth } from "@/lib/auth";
import { handle, json, readJson } from "@/lib/http";
import { createNote, listNotes, setTags, type ListFilter } from "@/lib/notes";

/** GET /api/notes?folder=&tag=&pinned=1&q=&view=all|trash|shared|reminders */
export const GET = handle(async (req: Request) => {
  const { user } = requireAuth(req);
  const p = new URL(req.url).searchParams;
  const filter: ListFilter = {
    folderId: p.get("folder") || undefined,
    tag: p.get("tag") || undefined,
    pinned: p.get("pinned") === "1",
    q: p.get("q") || undefined,
    view: (p.get("view") as ListFilter["view"]) || "all",
  };
  return json({ notes: listNotes(user.id, filter) });
});

export const POST = handle(async (req: Request) => {
  const { user } = requireAuth(req);
  const body = await readJson<{ title?: string; html?: string; folderId?: string | null; color?: string | null; pinned?: boolean; tags?: string[] }>(req);
  const note = createNote(user.id, {
    title: typeof body.title === "string" ? body.title : "",
    html: typeof body.html === "string" ? body.html : "",
    folderId: body.folderId ?? null,
    color: body.color ?? null,
    pinned: !!body.pinned,
  });
  if (Array.isArray(body.tags)) setTags(user.id, note.id, body.tags.map(String));
  return json({ note: listNotes(user.id).find((n) => n.id === note.id) ?? note }, { status: 201 });
});
