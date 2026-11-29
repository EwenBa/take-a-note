import { getDb, newId, nowIso, transaction } from "./db";
import { badRequest, forbidden, notFound } from "./http";
import { descendantFolderIds, sharedFolderPermissions } from "./notes";

export type FolderDto = {
  id: string;
  name: string;
  parentId: string | null;
  ownerId: string;
  ownerName: string;
  permission: "owner" | "read" | "write";
  shared: boolean;
};

type FolderRow = { id: string; owner_id: string; parent_id: string | null; name: string; owner_name: string };

export function listFolders(userId: string): FolderDto[] {
  const db = getDb();
  const perms = sharedFolderPermissions(userId);
  const rows = db
    .prepare(
      `SELECT f.id, f.owner_id, f.parent_id, f.name, u.display_name AS owner_name
       FROM folders f JOIN users u ON u.id = f.owner_id
       WHERE f.owner_id = ? OR f.id IN (SELECT value FROM json_each(?))
       ORDER BY f.name COLLATE NOCASE`,
    )
    .all(userId, JSON.stringify([...perms.keys()])) as FolderRow[];
  const sharedIds = new Set(
    (db.prepare("SELECT folder_id FROM shares WHERE folder_id IS NOT NULL").all() as { folder_id: string }[]).map((r) => r.folder_id),
  );
  const visible = new Set(rows.map((r) => r.id));
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    // Un dossier partagé apparaît à la racine chez le destinataire si son parent ne lui est pas visible.
    parentId: r.parent_id && visible.has(r.parent_id) ? r.parent_id : null,
    ownerId: r.owner_id,
    ownerName: r.owner_name,
    permission: r.owner_id === userId ? "owner" : (perms.get(r.id) ?? "read"),
    shared: sharedIds.has(r.id),
  }));
}

function requireOwnFolder(userId: string, folderId: string) {
  const f = getDb().prepare("SELECT owner_id FROM folders WHERE id = ?").get(folderId) as { owner_id: string } | undefined;
  if (!f) throw notFound("Dossier introuvable");
  if (f.owner_id !== userId) throw forbidden("Seul le propriétaire peut modifier ce dossier");
}

function cleanName(name: unknown): string {
  if (typeof name !== "string" || !name.trim()) throw badRequest("Nom de dossier requis");
  return name.trim().slice(0, 80);
}

export function createFolder(userId: string, input: { name: unknown; parentId?: string | null }): FolderDto {
  const name = cleanName(input.name);
  if (input.parentId) requireOwnFolder(userId, input.parentId);
  const id = newId();
  getDb()
    .prepare("INSERT INTO folders (id, owner_id, parent_id, name, created_at) VALUES (?, ?, ?, ?, ?)")
    .run(id, userId, input.parentId ?? null, name, nowIso());
  return listFolders(userId).find((f) => f.id === id)!;
}

export function updateFolder(userId: string, folderId: string, input: { name?: unknown; parentId?: string | null }) {
  requireOwnFolder(userId, folderId);
  const db = getDb();
  if (input.name !== undefined) db.prepare("UPDATE folders SET name = ? WHERE id = ?").run(cleanName(input.name), folderId);
  if (input.parentId !== undefined) {
    if (input.parentId) {
      requireOwnFolder(userId, input.parentId);
      if (input.parentId === folderId || descendantFolderIds(folderId).includes(input.parentId)) {
        throw badRequest("Impossible de ranger un dossier dans lui-même");
      }
    }
    db.prepare("UPDATE folders SET parent_id = ? WHERE id = ?").run(input.parentId ?? null, folderId);
  }
}

/** Supprimer un dossier met ses notes (et celles des sous-dossiers) à la corbeille. */
export function deleteFolder(userId: string, folderId: string) {
  requireOwnFolder(userId, folderId);
  const db = getDb();
  const ids = [folderId, ...descendantFolderIds(folderId)];
  transaction(db, () => {
    const now = nowIso();
    for (const id of ids) {
      const notes = db.prepare("SELECT id FROM notes WHERE folder_id = ? AND deleted_at IS NULL").all(id) as { id: string }[];
      for (const n of notes) {
        db.prepare("UPDATE notes SET deleted_at = ?, folder_id = NULL, pinned = 0 WHERE id = ?").run(now, n.id);
        db.prepare("DELETE FROM reminders WHERE note_id = ?").run(n.id);
      }
      db.prepare("UPDATE notes SET folder_id = NULL WHERE folder_id = ?").run(id);
    }
    db.prepare("DELETE FROM folders WHERE id = ?").run(folderId);
  });
}

export function isOwnFolder(userId: string, folderId: string): boolean {
  const f = getDb().prepare("SELECT owner_id FROM folders WHERE id = ?").get(folderId) as { owner_id: string } | undefined;
  return f?.owner_id === userId;
}
