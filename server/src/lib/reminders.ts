import { getDb, newId, nowIso } from "./db";
import { badRequest, notFound } from "./http";
import { requireNote } from "./notes";

export type Repeat = "none" | "daily" | "weekly" | "monthly";
const REPEATS: Repeat[] = ["none", "daily", "weekly", "monthly"];

export type ReminderDto = {
  id: string;
  noteId: string;
  noteTitle: string;
  taskLabel: string | null;
  dueAt: string;
  repeat: Repeat;
  done: boolean;
  updatedAt: string;
};

function parseDate(value: unknown): string {
  if (typeof value !== "string" || Number.isNaN(Date.parse(value))) throw badRequest("Date de rappel invalide");
  return new Date(value).toISOString();
}

function parseRepeat(value: unknown): Repeat {
  if (value === undefined || value === null) return "none";
  if (!REPEATS.includes(value as Repeat)) throw badRequest("Récurrence : none, daily, weekly ou monthly");
  return value as Repeat;
}

/** Prochaine échéance d'un rappel récurrent (toujours dans le futur). */
export function nextOccurrence(dueAt: string, repeat: Repeat, now = Date.now()): string | null {
  if (repeat === "none") return null;
  const d = new Date(dueAt);
  do {
    if (repeat === "daily") d.setDate(d.getDate() + 1);
    else if (repeat === "weekly") d.setDate(d.getDate() + 7);
    else d.setMonth(d.getMonth() + 1);
  } while (d.getTime() <= now);
  return d.toISOString();
}

const SELECT = `SELECT r.id, r.note_id AS noteId, n.title AS noteTitle, r.task_label AS taskLabel, r.due_at AS dueAt,
  r.repeat, r.done, r.updated_at AS updatedAt FROM reminders r JOIN notes n ON n.id = r.note_id`;

function toDto(row: Record<string, unknown>): ReminderDto {
  return { ...(row as unknown as ReminderDto), done: !!row.done };
}

/** Rappels de l'utilisateur (chacun ne reçoit que les rappels qu'il a posés). */
export function listReminders(userId: string, opts: { noteId?: string; includeDone?: boolean } = {}): ReminderDto[] {
  const rows = getDb()
    .prepare(
      `${SELECT} WHERE r.user_id = ? AND n.deleted_at IS NULL ${opts.includeDone ? "" : "AND r.done = 0"}
       ${opts.noteId ? "AND r.note_id = ?" : ""} ORDER BY r.due_at`,
    )
    .all(...(opts.noteId ? [userId, opts.noteId] : [userId])) as Record<string, unknown>[];
  return rows.map(toDto);
}

export function createReminder(
  userId: string,
  input: { noteId: string; dueAt: unknown; repeat?: unknown; taskLabel?: unknown },
): ReminderDto {
  requireNote(userId, input.noteId, "read");
  const id = newId();
  const now = nowIso();
  const label = typeof input.taskLabel === "string" && input.taskLabel.trim() ? input.taskLabel.trim().slice(0, 200) : null;
  getDb()
    .prepare(
      `INSERT INTO reminders (id, user_id, note_id, task_label, due_at, repeat, done, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?)`,
    )
    .run(id, userId, input.noteId, label, parseDate(input.dueAt), parseRepeat(input.repeat), now, now);
  return getReminder(userId, id);
}

export function getReminder(userId: string, id: string): ReminderDto {
  const row = getDb().prepare(`${SELECT} WHERE r.id = ? AND r.user_id = ?`).get(id, userId) as Record<string, unknown> | undefined;
  if (!row) throw notFound("Rappel introuvable");
  return toDto(row);
}

/**
 * action :
 *  - "snooze" + minutes (10, 60…) ou "tomorrow" → reporte
 *  - "done" → terminé ; un rappel récurrent passe à l'échéance suivante
 *  - sinon mise à jour des champs dueAt / repeat / taskLabel
 */
export function updateReminder(
  userId: string,
  id: string,
  input: { action?: string; minutes?: unknown; dueAt?: unknown; repeat?: unknown; taskLabel?: unknown },
): ReminderDto {
  const current = getReminder(userId, id);
  const db = getDb();
  const now = nowIso();
  if (input.action === "snooze") {
    let due: Date;
    if (input.minutes === "tomorrow") {
      due = new Date();
      due.setDate(due.getDate() + 1);
      due.setHours(9, 0, 0, 0);
    } else {
      const minutes = Number(input.minutes);
      if (!Number.isFinite(minutes) || minutes < 1 || minutes > 7 * 24 * 60) throw badRequest("Durée de report invalide");
      due = new Date(Date.now() + minutes * 60_000);
    }
    db.prepare("UPDATE reminders SET due_at = ?, done = 0, updated_at = ? WHERE id = ?").run(due.toISOString(), now, id);
  } else if (input.action === "done") {
    const next = nextOccurrence(current.dueAt, current.repeat);
    if (next) db.prepare("UPDATE reminders SET due_at = ?, updated_at = ? WHERE id = ?").run(next, now, id);
    else db.prepare("UPDATE reminders SET done = 1, updated_at = ? WHERE id = ?").run(now, id);
  } else {
    if (input.dueAt !== undefined) db.prepare("UPDATE reminders SET due_at = ?, done = 0 WHERE id = ?").run(parseDate(input.dueAt), id);
    if (input.repeat !== undefined) db.prepare("UPDATE reminders SET repeat = ? WHERE id = ?").run(parseRepeat(input.repeat), id);
    if (input.taskLabel !== undefined) {
      const label = typeof input.taskLabel === "string" && input.taskLabel.trim() ? input.taskLabel.trim().slice(0, 200) : null;
      db.prepare("UPDATE reminders SET task_label = ? WHERE id = ?").run(label, id);
    }
    db.prepare("UPDATE reminders SET updated_at = ? WHERE id = ?").run(now, id);
  }
  return getReminder(userId, id);
}

export function deleteReminder(userId: string, id: string) {
  getReminder(userId, id);
  getDb().prepare("DELETE FROM reminders WHERE id = ?").run(id);
}
