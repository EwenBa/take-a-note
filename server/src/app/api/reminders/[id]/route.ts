import { requireAuth } from "@/lib/auth";
import { handle, json, readJson } from "@/lib/http";
import { deleteReminder, updateReminder } from "@/lib/reminders";

type Ctx = { params: Promise<{ id: string }> };

/** { action: "snooze", minutes: 10 | 60 | "tomorrow" } · { action: "done" } · { dueAt, repeat, taskLabel } */
export const PATCH = handle(async (req: Request, ctx: Ctx) => {
  const { user } = requireAuth(req);
  const body = await readJson<{ action?: string; minutes?: unknown; dueAt?: unknown; repeat?: unknown; taskLabel?: unknown }>(req);
  return json({ reminder: updateReminder(user.id, (await ctx.params).id, body) });
});

export const DELETE = handle(async (req: Request, ctx: Ctx) => {
  deleteReminder(requireAuth(req).user.id, (await ctx.params).id);
  return json({ ok: true });
});
