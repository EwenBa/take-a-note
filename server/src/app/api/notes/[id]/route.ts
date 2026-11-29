import { requireAuth } from "@/lib/auth";
import { listNoteFiles } from "@/lib/files";
import { handle, json, readJson } from "@/lib/http";
import { requireNote, toDto, trashNote, updateNote, type NoteUpdate } from "@/lib/notes";
import { listReminders } from "@/lib/reminders";

type Ctx = { params: Promise<{ id: string }> };

export const GET = handle(async (req: Request, ctx: Ctx) => {
  const { user } = requireAuth(req);
  const { id } = await ctx.params;
  const { note, permission } = requireNote(user.id, id, "read");
  return json({
    note: toDto(note, user.id, permission),
    files: listNoteFiles(user.id, id),
    reminders: listReminders(user.id, { noteId: id }),
  });
});

export const PATCH = handle(async (req: Request, ctx: Ctx) => {
  const { user } = requireAuth(req);
  const { id } = await ctx.params;
  const body = await readJson<NoteUpdate>(req);
  const input: NoteUpdate = {};
  if (typeof body.title === "string") input.title = body.title;
  if (typeof body.html === "string") input.html = body.html;
  if (body.color !== undefined) input.color = body.color;
  if (typeof body.pinned === "boolean") input.pinned = body.pinned;
  if (body.folderId !== undefined) input.folderId = body.folderId;
  if (Array.isArray(body.tags)) input.tags = body.tags.map(String);
  if (typeof body.baseUpdatedAt === "string") input.baseUpdatedAt = body.baseUpdatedAt;
  return json({ note: updateNote(user.id, id, input) });
});

/** Met la note à la corbeille (propriétaire uniquement). */
export const DELETE = handle(async (req: Request, ctx: Ctx) => {
  const { user } = requireAuth(req);
  trashNote(user.id, (await ctx.params).id);
  return json({ ok: true });
});
