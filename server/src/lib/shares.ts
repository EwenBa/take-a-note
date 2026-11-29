import { getDb, newId, nowIso } from "./db";
import { badRequest, forbidden, notFound } from "./http";
import { requireNote } from "./notes";

export type ShareDto = { id: string; userId: string; username: string; displayName: string; permission: "read" | "write" };

function target(input: { noteId?: string; folderId?: string }) {
  if (!!input.noteId === !!input.folderId) throw badRequest("Indique une note ou un dossier");
  return input.noteId ? { col: "note_id", id: input.noteId } : { col: "folder_id", id: input.folderId! };
}

function requireOwner(userId: string, input: { noteId?: string; folderId?: string }) {
  if (input.noteId) {
    requireNote(userId, input.noteId, "owner");
    return;
  }
  const f = getDb().prepare("SELECT owner_id FROM folders WHERE id = ?").get(input.folderId!) as { owner_id: string } | undefined;
  if (!f) throw notFound("Dossier introuvable");
  if (f.owner_id !== userId) throw forbidden("Seul le propriétaire peut partager ce dossier");
}

export function listShares(userId: string, input: { noteId?: string; folderId?: string }): ShareDto[] {
  requireOwner(userId, input);
  const t = target(input);
  return getDb()
    .prepare(
      `SELECT s.id, s.user_id AS userId, u.username, u.display_name AS displayName, s.permission
       FROM shares s JOIN users u ON u.id = s.user_id WHERE s.${t.col} = ? ORDER BY u.display_name`,
    )
    .all(t.id) as ShareDto[];
}

export function addShare(
  userId: string,
  input: { noteId?: string; folderId?: string; username: string; permission: string },
): ShareDto[] {
  requireOwner(userId, input);
  if (input.permission !== "read" && input.permission !== "write") throw badRequest("Permission : read ou write");
  const db = getDb();
  const other = db.prepare("SELECT id, disabled FROM users WHERE username = ?").get(input.username) as
    | { id: string; disabled: number }
    | undefined;
  if (!other) throw notFound("Aucun compte avec cet identifiant");
  if (other.id === userId) throw badRequest("Inutile de partager avec toi-même");
  const t = target(input);
  const existing = db.prepare(`SELECT id FROM shares WHERE ${t.col} = ? AND user_id = ?`).get(t.id, other.id) as
    | { id: string }
    | undefined;
  if (existing) {
    db.prepare("UPDATE shares SET permission = ? WHERE id = ?").run(input.permission, existing.id);
  } else {
    db.prepare(
      `INSERT INTO shares (id, owner_id, user_id, ${t.col}, permission, created_at) VALUES (?, ?, ?, ?, ?, ?)`,
    ).run(newId(), userId, other.id, t.id, input.permission, nowIso());
  }
  return listShares(userId, input);
}

export function removeShare(userId: string, shareId: string) {
  const db = getDb();
  const s = db.prepare("SELECT owner_id, user_id FROM shares WHERE id = ?").get(shareId) as
    | { owner_id: string; user_id: string }
    | undefined;
  if (!s) throw notFound("Partage introuvable");
  // Le propriétaire retire un partage ; un destinataire peut aussi quitter un partage.
  if (s.owner_id !== userId && s.user_id !== userId) throw forbidden();
  db.prepare("DELETE FROM shares WHERE id = ?").run(shareId);
}

/** Liste des comptes actifs (pour choisir avec qui partager). */
export function listShareableUsers(userId: string) {
  return getDb()
    .prepare("SELECT username, display_name AS displayName FROM users WHERE disabled = 0 AND id <> ? ORDER BY display_name")
    .all(userId);
}
