import { requireAuth } from "@/lib/auth";
import { handle, json, readJson, str } from "@/lib/http";
import { createReminder, listReminders } from "@/lib/reminders";

export const GET = handle(async (req: Request) => {
  const { user } = requireAuth(req);
  const p = new URL(req.url).searchParams;
  return json({ reminders: listReminders(user.id, { noteId: p.get("noteId") || undefined, includeDone: p.get("done") === "1" }) });
});

/** { noteId, dueAt (ISO), repeat: none|daily|weekly|monthly, taskLabel? } */
export const POST = handle(async (req: Request) => {
  const { user } = requireAuth(req);
  const body = await readJson(req);
  const reminder = createReminder(user.id, {
    noteId: str(body.noteId, "noteId", { max: 64 }),
    dueAt: body.dueAt,
    repeat: body.repeat,
    taskLabel: body.taskLabel,
  });
  return json({ reminder }, { status: 201 });
});
