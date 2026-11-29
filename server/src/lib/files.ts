import { mkdirSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { getPaths, MAX_UPLOAD_BYTES } from "./config";
import { getDb, newId, nowIso } from "./db";
import { badRequest, forbidden, HttpError, notFound } from "./http";
import { getNoteRow, notePermission, requireNote, snapshotNote } from "./notes";

/** Extensions refusées (exécutables et scripts), cahier des charges § 8. */
const BLOCKED_EXTENSIONS = new Set([
  "exe", "msi", "bat", "cmd", "com", "scr", "pif", "ps1", "psm1", "vbs", "vbe", "js", "jse", "wsf", "wsh",
  "hta", "cpl", "jar", "apk", "app", "dmg", "pkg", "deb", "rpm", "sh", "bash", "run", "bin", "elf", "dll", "so",
  "lnk", "reg", "appimage", "msix", "appx",
]);

export type FileDto = { id: string; name: string; mime: string; size: number; url: string; isImage: boolean };

export function checkUpload(name: string, size: number, head: Uint8Array) {
  if (size > MAX_UPLOAD_BYTES) throw new HttpError(413, "Fichier trop gros (25 Mo maximum)", "too_large");
  if (size === 0) throw badRequest("Fichier vide");
  const ext = name.toLowerCase().split(".").pop() ?? "";
  if (name.includes(".") && BLOCKED_EXTENSIONS.has(ext)) throw badRequest("Les fichiers exécutables sont refusés");
  // Signatures binaires : Windows (MZ), Linux (ELF), macOS (Mach-O), scripts (#!).
  const sig = Array.from(head.slice(0, 4));
  const isMz = sig[0] === 0x4d && sig[1] === 0x5a;
  const isElf = sig[0] === 0x7f && sig[1] === 0x45 && sig[2] === 0x4c && sig[3] === 0x46;
  const isMachO = [0xfeedface, 0xfeedfacf, 0xcefaedfe, 0xcffaedfe].includes(
    ((sig[0] << 24) | (sig[1] << 16) | (sig[2] << 8) | sig[3]) >>> 0,
  );
  const isShebang = sig[0] === 0x23 && sig[1] === 0x21;
  if (isMz || isElf || isMachO || isShebang) throw badRequest("Les fichiers exécutables sont refusés");
}

function safeName(name: string): string {
  const base = path.basename(name).replace(/[\u0000-\u001f<>:"/\\|?*]/g, "_").trim();
  return (base || "fichier").slice(0, 150);
}

export async function saveUpload(userId: string, file: File, noteId: string | null): Promise<FileDto> {
  if (noteId) requireNote(userId, noteId, "write");
  const buf = new Uint8Array(await file.arrayBuffer());
  const name = safeName(file.name);
  checkUpload(name, buf.byteLength, buf);
  const id = newId();
  const dir = getPaths().uploads;
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, id), buf);
  const mime = file.type && /^[\w.+-]+\/[\w.+-]+$/.test(file.type) ? file.type : "application/octet-stream";
  // Le fichier appartient au propriétaire de la note (il est supprimé avec elle).
  const ownerId = noteId ? getNoteRow(noteId)!.owner_id : userId;
  getDb()
    .prepare("INSERT INTO files (id, owner_id, note_id, name, mime, size, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)")
    .run(id, ownerId, noteId, name, mime, buf.byteLength, nowIso());
  return toFileDto({ id, name, mime, size: buf.byteLength });
}

export function toFileDto(f: { id: string; name: string; mime: string; size: number }): FileDto {
  return { ...f, url: `/api/files/${f.id}`, isImage: /^image\/(png|jpe?g|gif|webp|avif)$/.test(f.mime) };
}

export function getFileForUser(userId: string, fileId: string) {
  const f = getDb().prepare("SELECT * FROM files WHERE id = ?").get(fileId) as
    | { id: string; owner_id: string; note_id: string | null; name: string; mime: string; size: number }
    | undefined;
  if (!f) throw notFound("Fichier introuvable");
  if (f.owner_id !== userId) {
    const note = f.note_id ? getNoteRow(f.note_id) : undefined;
    if (!note || !notePermission(userId, note)) throw forbidden();
  }
  const filePath = path.join(getPaths().uploads, f.id);
  try {
    statSync(filePath);
  } catch {
    throw notFound("Fichier introuvable sur le disque");
  }
  return { ...f, path: filePath };
}

export function listNoteFiles(userId: string, noteId: string): FileDto[] {
  requireNote(userId, noteId, "read");
  return (
    getDb().prepare("SELECT id, name, mime, size FROM files WHERE note_id = ? AND deleted_at IS NULL ORDER BY created_at").all(noteId) as {
      id: string; name: string; mime: string; size: number;
    }[]
  ).map(toFileDto);
}

/**
 * Retire une pièce jointe. Le fichier est gardé 30 jours (comme l'historique) :
 * restaurer une version de la note le fait revenir.
 */
export function deleteFile(userId: string, fileId: string) {
  const f = getFileForUser(userId, fileId);
  if (f.note_id) {
    const { note } = requireNote(userId, f.note_id, "write");
    snapshotNote(note); // l'état « avec la pièce jointe » devient restaurable
  } else if (f.owner_id !== userId) throw forbidden();
  getDb().prepare("UPDATE files SET deleted_at = ? WHERE id = ?").run(nowIso(), fileId);
}
