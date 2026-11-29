import { rmSync } from "node:fs";
import path from "node:path";
import { getPaths } from "./config";
import { getDb, newId, nowIso, transaction } from "./db";
import { badRequest, forbidden, notFound } from "./http";
import { htmlToText, sanitizeNoteHtml } from "./sanitize";

export type Permission = "owner" | "write" | "read";

export type NoteRow = {
  id: string;
  owner_id: string;
  folder_id: string | null;
  title: string;
  content_html: string;
  content_text: string;
  color: string | null;
  pinned: number;
  created_at: string;
  updated_at: string;
  updated_by: string | null;
  deleted_at: string | null;
};

export type NoteDto = {
  id: string;
  ownerId: string;
  ownerName: string;
  folderId: string | null;
  title: string;
  html: string;
  text: string;
  color: string | null;
  pinned: boolean;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
  permission: Permission;
  tags: string[];
  shared: boolean;
};

export const NOTE_COLORS = ["coral", "yellow", "green", "teal", "blue", "purple", "pink", "gray"] as const;
const TRASH_DAYS = 30;
const VERSION_DAYS = 30;
/** Une nouvelle version est gardée si la précédente a plus de 10 min (évite une version par frappe). */
const VERSION_GAP_MS = 10 * 60_000;

const rank = (p: Permission | "none") => ({ none: 0, read: 1, write: 2, owner: 3 })[p];

// ---------- Droits ----------

/** Dossiers partagés avec l'utilisateur (et leurs sous-dossiers), avec la permission la plus forte. */
export function sharedFolderPermissions(userId: string): Map<string, "read" | "write"> {
  const rows = getDb()
    .prepare(
      `WITH RECURSIVE shared(id, perm) AS (
         SELECT s.folder_id, s.permission FROM shares s
         JOIN users o ON o.id = s.owner_id AND o.disabled = 0
         WHERE s.user_id = ? AND s.folder_id IS NOT NULL
         UNION
         SELECT f.id, shared.perm FROM folders f JOIN shared ON f.parent_id = shared.id
       )
       SELECT id, perm FROM shared`,
    )
    .all(userId) as { id: string; perm: "read" | "write" }[];
  const map = new Map<string, "read" | "write">();
  for (const r of rows) {
    if (map.get(r.id) !== "write") map.set(r.id, r.perm);
  }
  return map;
}

export function notePermission(userId: string, note: NoteRow, folderPerms?: Map<string, "read" | "write">): Permission | null {
  if (note.owner_id === userId) return "owner";
  if (note.deleted_at) return null;
  const db = getDb();
  const owner = db.prepare("SELECT disabled FROM users WHERE id = ?").get(note.owner_id) as { disabled: number } | undefined;
  if (!owner || owner.disabled) return null;
  let best: Permission | "none" = "none";
  const direct = db
    .prepare("SELECT permission FROM shares WHERE note_id = ? AND user_id = ?")
    .get(note.id, userId) as { permission: "read" | "write" } | undefined;
  if (direct) best = direct.permission;
  if (note.folder_id) {
    const perms = folderPerms ?? sharedFolderPermissions(userId);
    const fp = perms.get(note.folder_id);
    if (fp && rank(fp) > rank(best)) best = fp;
  }
  return best === "none" ? null : best;
}

export function getNoteRow(id: string): NoteRow | undefined {
  return getDb().prepare("SELECT * FROM notes WHERE id = ?").get(id) as NoteRow | undefined;
}

export function requireNote(userId: string, noteId: string, need: Permission): { note: NoteRow; permission: Permission } {
  const note = getNoteRow(noteId);
  if (!note) throw notFound("Note introuvable");
  const permission = notePermission(userId, note);
  if (!permission) throw notFound("Note introuvable");
  if (rank(permission) < rank(need)) {
    throw forbidden(need === "owner" ? "Seul le propriétaire peut faire ça" : "Cette note est en lecture seule");
  }
  return { note, permission };
}

// ---------- Lecture ----------

function tagsFor(noteId: string, userId: string): string[] {
  return (
    getDb()
      .prepare(
        `SELECT t.name FROM note_tags nt JOIN tags t ON t.id = nt.tag_id
         WHERE nt.note_id = ? AND t.owner_id = ? ORDER BY t.name`,
      )
      .all(noteId, userId) as { name: string }[]
  ).map((r) => r.name);
}

function isShared(noteId: string, folderId: string | null): boolean {
  const db = getDb();
  if (db.prepare("SELECT 1 FROM shares WHERE note_id = ? LIMIT 1").get(noteId)) return true;
  if (!folderId) return false;
  return !!db
    .prepare(
      `WITH RECURSIVE up(id, parent_id) AS (
         SELECT id, parent_id FROM folders WHERE id = ?
         UNION SELECT f.id, f.parent_id FROM folders f JOIN up ON f.id = up.parent_id
       )
       SELECT 1 FROM shares WHERE folder_id IN (SELECT id FROM up) LIMIT 1`,
    )
    .get(folderId);
}

export function toDto(note: NoteRow, userId: string, permission: Permission): NoteDto {
  const owner = getDb().prepare("SELECT display_name FROM users WHERE id = ?").get(note.owner_id) as
    | { display_name: string }
    | undefined;
  return {
    id: note.id,
    ownerId: note.owner_id,
    ownerName: owner?.display_name ?? "?",
    // Un dossier du propriétaire n'a pas de sens pour les destinataires d'un partage direct.
    folderId: permission === "owner" || sharedFolderPermissions(userId).has(note.folder_id ?? "") ? note.folder_id : null,
    title: note.title,
    html: note.content_html,
    text: note.content_text,
    color: note.color,
    pinned: !!note.pinned,
    createdAt: note.created_at,
    updatedAt: note.updated_at,
    deletedAt: note.deleted_at,
    permission,
    tags: tagsFor(note.id, userId),
    shared: isShared(note.id, note.folder_id),
  };
}

export type ListFilter = {
  folderId?: string;
  tag?: string;
  pinned?: boolean;
  q?: string;
  view?: "all" | "trash" | "shared" | "reminders";
};

/** Échappe une recherche utilisateur pour FTS5 : chaque mot devient un préfixe entre guillemets. */
export function ftsQuery(q: string): string | null {
  const words = q
    .normalize("NFKC")
    .split(/\s+/)
    .map((w) => w.replace(/"/g, ""))
    .filter((w) => w.length > 0)
    .slice(0, 12);
  return words.length ? words.map((w) => `"${w}"*`).join(" ") : null;
}

export function listNotes(userId: string, filter: ListFilter = {}): NoteDto[] {
  const db = getDb();
  if (filter.view === "trash") {
    const rows = db
      .prepare("SELECT * FROM notes WHERE owner_id = ? AND deleted_at IS NOT NULL ORDER BY deleted_at DESC")
      .all(userId) as NoteRow[];
    return rows.map((n) => toDto(n, userId, "owner"));
  }

  const folderPerms = sharedFolderPermissions(userId);
  let rows = db
    .prepare(
      `SELECT n.* FROM notes n JOIN users o ON o.id = n.owner_id
       WHERE n.deleted_at IS NULL AND (
         n.owner_id = ?
         OR (o.disabled = 0 AND (
           n.id IN (SELECT note_id FROM shares WHERE user_id = ? AND note_id IS NOT NULL)
           OR n.folder_id IN (SELECT value FROM json_each(?))
         ))
       )
       ORDER BY n.pinned DESC, n.updated_at DESC`,
    )
    .all(userId, userId, JSON.stringify([...folderPerms.keys()])) as NoteRow[];

  if (filter.q) {
    const match = ftsQuery(filter.q);
    if (match) {
      const ids = new Set(
        (db.prepare("SELECT note_id FROM notes_fts WHERE notes_fts MATCH ?").all(match) as { note_id: string }[]).map(
          (r) => r.note_id,
        ),
      );
      rows = rows.filter((n) => ids.has(n.id));
    }
  }
  if (filter.folderId) {
    const ids = new Set([filter.folderId, ...descendantFolderIds(filter.folderId)]);
    rows = rows.filter((n) => n.folder_id && ids.has(n.folder_id));
  }
  if (filter.pinned) rows = rows.filter((n) => n.pinned);
  if (filter.view === "shared") rows = rows.filter((n) => n.owner_id !== userId);

  let dtos = rows.map((n) => toDto(n, userId, notePermission(userId, n, folderPerms) ?? "read"));
  if (filter.tag) dtos = dtos.filter((d) => d.tags.includes(filter.tag!));
  if (filter.view === "reminders") {
    const withReminders = new Set(
      (db.prepare("SELECT DISTINCT note_id FROM reminders WHERE user_id = ? AND done = 0").all(userId) as {
        note_id: string;
      }[]).map((r) => r.note_id),
    );
    dtos = dtos.filter((d) => withReminders.has(d.id));
  }
  return dtos;
}

export function descendantFolderIds(folderId: string): string[] {
  return (
    getDb()
      .prepare(
        `WITH RECURSIVE d(id) AS (SELECT id FROM folders WHERE parent_id = ?
           UNION SELECT f.id FROM folders f JOIN d ON f.parent_id = d.id)
         SELECT id FROM d`,
      )
      .all(folderId) as { id: string }[]
  ).map((r) => r.id);
}

// ---------- Écriture ----------

function indexNote(noteId: string, title: string, text: string) {
  const db = getDb();
  db.prepare("DELETE FROM notes_fts WHERE note_id = ?").run(noteId);
  db.prepare("INSERT INTO notes_fts (note_id, title, body) VALUES (?, ?, ?)").run(noteId, title, text);
}

function checkColor(color: unknown): string | null {
  if (color === null || color === undefined || color === "") return null;
  if (typeof color !== "string" || !(NOTE_COLORS as readonly string[]).includes(color)) throw badRequest("Couleur inconnue");
  return color;
}

export function ownFolder(userId: string, folderId: string | null | undefined): string | null {
  if (!folderId) return null;
  const f = getDb().prepare("SELECT owner_id FROM folders WHERE id = ?").get(folderId) as { owner_id: string } | undefined;
  if (!f) throw notFound("Dossier introuvable");
  if (f.owner_id === userId) return folderId;
  // On peut aussi créer une note dans un dossier partagé en modification.
  if (sharedFolderPermissions(userId).get(folderId) === "write") return folderId;
  throw forbidden("Ce dossier ne t'appartient pas");
}

export function createNote(
  userId: string,
  input: { title?: string; html?: string; folderId?: string | null; color?: string | null; pinned?: boolean; createdAt?: string; updatedAt?: string },
): NoteDto {
  const db = getDb();
  const id = newId();
  const html = sanitizeNoteHtml(input.html ?? "");
  const text = htmlToText(html);
  const title = (input.title ?? "").slice(0, 300);
  const folderId = ownFolder(userId, input.folderId);
  // Une note créée dans le dossier partagé d'un autre lui appartient (elle disparaît s'il la supprime).
  const ownerId = folderId
    ? (db.prepare("SELECT owner_id FROM folders WHERE id = ?").get(folderId) as { owner_id: string }).owner_id
    : userId;
  const now = nowIso();
  transaction(db, () => {
    db.prepare(
      `INSERT INTO notes (id, owner_id, folder_id, title, content_html, content_text, color, pinned, created_at, updated_at, updated_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(id, ownerId, folderId, title, html, text, checkColor(input.color), input.pinned ? 1 : 0, input.createdAt ?? now, input.updatedAt ?? now, userId);
    indexNote(id, title, text);
  });
  const note = getNoteRow(id)!;
  return toDto(note, userId, notePermission(userId, note) ?? "owner");
}

export type NoteUpdate = {
  title?: string;
  html?: string;
  color?: string | null;
  pinned?: boolean;
  folderId?: string | null;
  tags?: string[];
  /** updatedAt connu par le client : s'il diffère, l'ancienne version est gardée dans l'historique. */
  baseUpdatedAt?: string;
};

export function updateNote(userId: string, noteId: string, input: NoteUpdate): NoteDto {
  const db = getDb();
  const { note, permission } = requireNote(userId, noteId, "write");
  const contentChanges = input.title !== undefined || input.html !== undefined;

  transaction(db, () => {
    if (contentChanges) {
      const last = db
        .prepare("SELECT created_at FROM note_versions WHERE note_id = ? ORDER BY created_at DESC LIMIT 1")
        .get(noteId) as { created_at: string } | undefined;
      const conflict = !!input.baseUpdatedAt && input.baseUpdatedAt !== note.updated_at;
      const otherEditor = note.updated_by !== userId;
      const stale = !last || Date.now() - Date.parse(last.created_at) > VERSION_GAP_MS;
      if ((conflict || otherEditor || stale) && (note.title || note.content_html)) snapshotNote(note);
      const title = input.title !== undefined ? input.title.slice(0, 300) : note.title;
      const html = input.html !== undefined ? sanitizeNoteHtml(input.html) : note.content_html;
      const text = htmlToText(html);
      db.prepare("UPDATE notes SET title = ?, content_html = ?, content_text = ?, updated_at = ?, updated_by = ? WHERE id = ?").run(
        title, html, text, nowIso(), userId, noteId,
      );
      indexNote(noteId, title, text);
    }
    if (input.color !== undefined) db.prepare("UPDATE notes SET color = ? WHERE id = ?").run(checkColor(input.color), noteId);
    if (input.pinned !== undefined) db.prepare("UPDATE notes SET pinned = ? WHERE id = ?").run(input.pinned ? 1 : 0, noteId);
    if (input.folderId !== undefined) {
      if (permission !== "owner") throw forbidden("Seul le propriétaire peut déplacer la note");
      if (input.folderId) {
        const f = db.prepare("SELECT owner_id FROM folders WHERE id = ?").get(input.folderId) as { owner_id: string } | undefined;
        if (!f) throw notFound("Dossier introuvable");
        if (f.owner_id !== note.owner_id) throw forbidden("On ne peut ranger une note que dans ses propres dossiers");
      }
      db.prepare("UPDATE notes SET folder_id = ? WHERE id = ?").run(input.folderId || null, noteId);
    }
    if (input.tags !== undefined) setTags(userId, noteId, input.tags);
  });
  const fresh = getNoteRow(noteId)!;
  return toDto(fresh, userId, permission);
}

export function setTags(userId: string, noteId: string, names: string[]) {
  const db = getDb();
  const clean = [...new Set(names.map((n) => n.trim().replace(/^#/, "").slice(0, 40)).filter(Boolean))].slice(0, 30);
  db.prepare(
    "DELETE FROM note_tags WHERE note_id = ? AND tag_id IN (SELECT id FROM tags WHERE owner_id = ?)",
  ).run(noteId, userId);
  for (const name of clean) {
    db.prepare("INSERT OR IGNORE INTO tags (id, owner_id, name) VALUES (?, ?, ?)").run(newId(), userId, name);
    const tag = db.prepare("SELECT id FROM tags WHERE owner_id = ? AND name = ?").get(userId, name) as { id: string };
    db.prepare("INSERT OR IGNORE INTO note_tags (note_id, tag_id) VALUES (?, ?)").run(noteId, tag.id);
  }
  // Nettoie les tags qui ne servent plus.
  db.prepare("DELETE FROM tags WHERE owner_id = ? AND id NOT IN (SELECT tag_id FROM note_tags)").run(userId);
}

export function listTags(userId: string): { name: string; count: number }[] {
  return getDb()
    .prepare(
      `SELECT t.name, COUNT(n.id) AS count FROM tags t
       JOIN note_tags nt ON nt.tag_id = t.id JOIN notes n ON n.id = nt.note_id AND n.deleted_at IS NULL
       WHERE t.owner_id = ? GROUP BY t.id ORDER BY t.name`,
    )
    .all(userId) as { name: string; count: number }[];
}

/** Corbeille : seule le propriétaire supprime ; la note disparaît pour tout le monde et ses rappels sont annulés. */
export function trashNote(userId: string, noteId: string) {
  const db = getDb();
  requireNote(userId, noteId, "owner");
  transaction(db, () => {
    db.prepare("UPDATE notes SET deleted_at = ?, pinned = 0 WHERE id = ?").run(nowIso(), noteId);
    db.prepare("DELETE FROM reminders WHERE note_id = ?").run(noteId);
  });
}

export function restoreNote(userId: string, noteId: string): NoteDto {
  requireNote(userId, noteId, "owner");
  getDb().prepare("UPDATE notes SET deleted_at = NULL, updated_at = ? WHERE id = ?").run(nowIso(), noteId);
  return toDto(getNoteRow(noteId)!, userId, "owner");
}

export function purgeNote(noteId: string) {
  const db = getDb();
  const files = db.prepare("SELECT id FROM files WHERE note_id = ?").all(noteId) as { id: string }[];
  transaction(db, () => {
    db.prepare("DELETE FROM notes_fts WHERE note_id = ?").run(noteId);
    db.prepare("DELETE FROM files WHERE note_id = ?").run(noteId);
    db.prepare("DELETE FROM notes WHERE id = ?").run(noteId);
  });
  for (const f of files) removeStoredFile(f.id);
}

export function deleteForever(userId: string, noteId: string) {
  const { note } = requireNote(userId, noteId, "owner");
  if (!note.deleted_at) throw badRequest("La note doit d'abord être dans la corbeille");
  purgeNote(noteId);
}

export function emptyTrash(userId: string) {
  const rows = getDb().prepare("SELECT id FROM notes WHERE owner_id = ? AND deleted_at IS NOT NULL").all(userId) as { id: string }[];
  for (const r of rows) purgeNote(r.id);
}

export function removeStoredFile(fileId: string) {
  try {
    rmSync(path.join(getPaths().uploads, fileId), { force: true });
  } catch {
    /* déjà supprimé */
  }
}

// ---------- Historique ----------

/** Pièces jointes actives d'une note (gardées avec chaque version pour pouvoir les restaurer). */
function activeFileIds(noteId: string): string[] {
  return (
    getDb().prepare("SELECT id FROM files WHERE note_id = ? AND deleted_at IS NULL ORDER BY created_at").all(noteId) as { id: string }[]
  ).map((r) => r.id);
}

/** Archive l'état actuel de la note (texte + pièces jointes) dans l'historique. */
export function snapshotNote(note: NoteRow) {
  getDb()
    .prepare(
      "INSERT INTO note_versions (id, note_id, title, content_html, created_at, created_by, file_ids) VALUES (?, ?, ?, ?, ?, ?, ?)",
    )
    .run(newId(), note.id, note.title, note.content_html, nowIso(), note.updated_by, JSON.stringify(activeFileIds(note.id)));
}

export function listVersions(userId: string, noteId: string) {
  requireNote(userId, noteId, "read");
  return getDb()
    .prepare(
      `SELECT v.id, v.title, v.content_html AS html, v.created_at AS createdAt, u.display_name AS author
       FROM note_versions v LEFT JOIN users u ON u.id = v.created_by
       WHERE v.note_id = ? ORDER BY v.created_at DESC`,
    )
    .all(noteId);
}

export function restoreVersion(userId: string, noteId: string, versionId: string): NoteDto {
  const { note } = requireNote(userId, noteId, "write");
  const db = getDb();
  const v = db.prepare("SELECT * FROM note_versions WHERE id = ? AND note_id = ?").get(versionId, noteId) as
    | { title: string; content_html: string; file_ids: string }
    | undefined;
  if (!v) throw notFound("Version introuvable");
  // Force l'archivage de l'état actuel avant de restaurer.
  const restored = updateNote(userId, noteId, { title: v.title, html: v.content_html, baseUpdatedAt: `${note.updated_at}-restore` });
  // Pièces jointes de la version + images/fichiers cités dans son contenu : on les ressort de la « corbeille » des fichiers.
  const ids = new Set<string>(JSON.parse(v.file_ids || "[]") as string[]);
  for (const m of v.content_html.matchAll(/\/api\/files\/([0-9a-f-]{36})/g)) ids.add(m[1]);
  for (const id of ids) {
    db.prepare("UPDATE files SET deleted_at = NULL, note_id = ? WHERE id = ? AND owner_id = ?").run(noteId, id, note.owner_id);
  }
  return restored;
}

// ---------- Nettoyage (corbeille et historique de plus de 30 jours) ----------

export function purgeExpired(now = Date.now()) {
  const db = getDb();
  const trashLimit = new Date(now - TRASH_DAYS * 86_400_000).toISOString();
  const versionLimit = new Date(now - VERSION_DAYS * 86_400_000).toISOString();
  const expired = db.prepare("SELECT id FROM notes WHERE deleted_at IS NOT NULL AND deleted_at < ?").all(trashLimit) as { id: string }[];
  for (const r of expired) purgeNote(r.id);
  const versions = db.prepare("DELETE FROM note_versions WHERE created_at < ?").run(versionLimit);
  // Pièces jointes supprimées depuis plus de 30 jours : effacées pour de bon.
  const oldFiles = db.prepare("SELECT id FROM files WHERE deleted_at IS NOT NULL AND deleted_at < ?").all(versionLimit) as { id: string }[];
  for (const f of oldFiles) {
    db.prepare("DELETE FROM files WHERE id = ?").run(f.id);
    removeStoredFile(f.id);
  }
  db.prepare("DELETE FROM sessions WHERE expires_at IS NOT NULL AND expires_at < ?").run(new Date(now).toISOString());
  return { notes: expired.length, versions: Number(versions.changes) };
}
