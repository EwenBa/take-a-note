import { readFileSync } from "node:fs";
import path from "node:path";
import { strToU8, unzipSync, zipSync, type Zippable } from "fflate";
import { marked } from "marked";
import TurndownService from "turndown";
import { MAX_UPLOAD_BYTES, getPaths } from "./config";
import { getDb, newId, nowIso } from "./db";
import { checkUpload } from "./files";
import { createFolder } from "./folders";
import { badRequest } from "./http";
import { createNote, setTags, updateNote, type NoteDto } from "./notes";
import { escapeHtml } from "./sanitize";
import { writeFileSync, mkdirSync } from "node:fs";

// ---------- Export Markdown + ZIP ----------

function turndown(): TurndownService {
  const td = new TurndownService({ headingStyle: "atx", codeBlockStyle: "fenced", bulletListMarker: "-" });
  td.addRule("taskItem", {
    filter: (node) => node.nodeName === "LI" && (node as HTMLElement).getAttribute("data-type") === "taskItem",
    replacement: (content, node) => {
      const checked = (node as HTMLElement).getAttribute("data-checked") === "true";
      return `- [${checked ? "x" : " "}] ${content.trim().replace(/\n+/g, " ")}\n`;
    },
  });
  td.addRule("taskCheckbox", { filter: (node) => node.nodeName === "LABEL", replacement: () => "" });
  return td;
}

export function htmlToMarkdown(html: string): string {
  return turndown().turndown(html || "");
}

function slug(name: string, fallback: string): string {
  const s = name.replace(/[\u0000-\u001f<>:"/\\|?*]/g, "_").replace(/\s+/g, " ").trim().slice(0, 80);
  return s || fallback;
}

/** ZIP de toutes les notes de l'utilisateur : un .md par note, rangé par dossier, pièces jointes dans attachments/. */
export function exportUserZip(userId: string): Uint8Array {
  const db = getDb();
  const folders = db.prepare("SELECT id, parent_id, name FROM folders WHERE owner_id = ?").all(userId) as {
    id: string; parent_id: string | null; name: string;
  }[];
  const byId = new Map(folders.map((f) => [f.id, f]));
  const folderPath = (id: string | null): string => {
    const parts: string[] = [];
    let cur = id ? byId.get(id) : undefined;
    let guard = 0;
    while (cur && guard++ < 50) {
      parts.unshift(slug(cur.name, "dossier"));
      cur = cur.parent_id ? byId.get(cur.parent_id) : undefined;
    }
    return parts.join("/");
  };

  const notes = db
    .prepare("SELECT id, folder_id, title, content_html, pinned, color, created_at, updated_at FROM notes WHERE owner_id = ? AND deleted_at IS NULL")
    .all(userId) as { id: string; folder_id: string | null; title: string; content_html: string; pinned: number; color: string | null; created_at: string; updated_at: string }[];

  const zip: Zippable = {};
  const used = new Set<string>();
  for (const n of notes) {
    const tags = (db.prepare(
      "SELECT t.name FROM note_tags nt JOIN tags t ON t.id = nt.tag_id WHERE nt.note_id = ? AND t.owner_id = ?",
    ).all(n.id, userId) as { name: string }[]).map((t) => t.name);
    let html = n.content_html;
    const files = db.prepare("SELECT id, name FROM files WHERE note_id = ? AND deleted_at IS NULL").all(n.id) as { id: string; name: string }[];
    for (const f of files) {
      const rel = `attachments/${f.id.slice(0, 8)}-${slug(f.name, "fichier")}`;
      try {
        zip[rel] = readFileSync(path.join(getPaths().uploads, f.id));
      } catch {
        continue;
      }
      html = html.split(`/api/files/${f.id}`).join(`__ROOT__/${rel}`);
    }
    const dir = folderPath(n.folder_id);
    const depth = dir ? dir.split("/").length : 0;
    html = html.split("__ROOT__/").join("../".repeat(depth));
    const front = [
      "---",
      `title: ${JSON.stringify(n.title)}`,
      `created: ${n.created_at}`,
      `updated: ${n.updated_at}`,
      n.pinned ? "pinned: true" : null,
      n.color ? `color: ${n.color}` : null,
      tags.length ? `tags: [${tags.map((t) => JSON.stringify(t)).join(", ")}]` : null,
      "---",
      "",
    ].filter((l) => l !== null).join("\n");
    const base = `${dir ? `${dir}/` : ""}${slug(n.title, "Sans titre")}`;
    let file = `${base}.md`;
    let i = 2;
    while (used.has(file)) file = `${base} (${i++}).md`;
    used.add(file);
    zip[file] = strToU8(`${front}${htmlToMarkdown(html)}\n`);
  }
  if (Object.keys(zip).length === 0) zip["LISEZMOI.txt"] = strToU8("Aucune note à exporter.\n");
  return zipSync(zip, { level: 6 });
}

// ---------- Import ----------

export type ImportResult = { notes: number; files: number; skipped: number };

function storeImportedFile(ownerId: string, noteId: string, name: string, data: Uint8Array, mime: string): string | null {
  try {
    checkUpload(name, data.byteLength, data);
  } catch {
    return null;
  }
  const id = newId();
  const dir = getPaths().uploads;
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, id), data);
  getDb()
    .prepare("INSERT INTO files (id, owner_id, note_id, name, mime, size, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)")
    .run(id, ownerId, noteId, name, mime, data.byteLength, nowIso());
  return `/api/files/${id}`;
}

function mimeOf(name: string): string {
  const ext = name.toLowerCase().split(".").pop();
  return (
    { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", pdf: "application/pdf", "3gp": "audio/3gpp", m4a: "audio/mp4" } as Record<string, string>
  )[ext ?? ""] ?? "application/octet-stream";
}

const KEEP_COLORS: Record<string, string | null> = {
  DEFAULT: null, RED: "coral", ORANGE: "coral", YELLOW: "yellow", GREEN: "green", TEAL: "teal",
  BLUE: "blue", CERULEAN: "blue", PURPLE: "purple", PINK: "pink", BROWN: "gray", GRAY: "gray",
};

type KeepNote = {
  title?: string;
  textContent?: string;
  textContentHtml?: string;
  listContent?: { text: string; isChecked: boolean }[];
  isPinned?: boolean;
  isTrashed?: boolean;
  color?: string;
  labels?: { name: string }[];
  attachments?: { filePath: string; mimetype?: string }[];
  createdTimestampUsec?: number;
  userEditedTimestampUsec?: number;
};

function paragraphs(text: string): string {
  return text
    .split(/\n/)
    .map((line) => `<p>${escapeHtml(line)}</p>`)
    .join("");
}

/** Import Google Keep depuis l'archive Google Takeout (.zip contenant Takeout/Keep/*.json). */
export function importKeep(userId: string, zipData: Uint8Array): ImportResult {
  const entries = unzipSync(zipData);
  const names = Object.keys(entries);
  const jsonFiles = names.filter((n) => /(^|\/)Keep\/[^/]+\.json$/i.test(n) || (/\.json$/i.test(n) && !n.includes("/")));
  if (jsonFiles.length === 0) throw badRequest("Aucune note Google Keep trouvée dans l'archive (dossier Takeout/Keep)");
  const folder = createFolder(userId, { name: "Import Google Keep" });
  const result: ImportResult = { notes: 0, files: 0, skipped: 0 };
  const decoder = new TextDecoder();

  for (const file of jsonFiles) {
    let k: KeepNote;
    try {
      k = JSON.parse(decoder.decode(entries[file]));
    } catch {
      result.skipped++;
      continue;
    }
    if (k.isTrashed) {
      result.skipped++;
      continue;
    }
    let html = "";
    if (k.listContent?.length) {
      html += `<ul data-type="taskList">${k.listContent
        .map((i) => `<li data-type="taskItem" data-checked="${i.isChecked ? "true" : "false"}"><label><input type="checkbox"${i.isChecked ? " checked" : ""}></label><div><p>${escapeHtml(i.text)}</p></div></li>`)
        .join("")}</ul>`;
    } else if (k.textContent) {
      html += paragraphs(k.textContent);
    }
    const toIso = (us?: number) => (us ? new Date(us / 1000).toISOString() : undefined);
    const note = createNote(userId, {
      title: k.title ?? "",
      html,
      folderId: folder.id,
      color: KEEP_COLORS[k.color ?? "DEFAULT"] ?? null,
      pinned: !!k.isPinned,
      createdAt: toIso(k.createdTimestampUsec),
      updatedAt: toIso(k.userEditedTimestampUsec),
    });
    const dir = file.includes("/") ? file.slice(0, file.lastIndexOf("/") + 1) : "";
    let extra = "";
    for (const att of k.attachments ?? []) {
      const data = entries[dir + att.filePath] ?? entries[names.find((n) => n.endsWith(`/${att.filePath}`)) ?? ""];
      if (!data) continue;
      const url = storeImportedFile(note.ownerId, note.id, att.filePath, data, att.mimetype ?? mimeOf(att.filePath));
      if (!url) continue;
      result.files++;
      extra += (att.mimetype ?? mimeOf(att.filePath)).startsWith("image/")
        ? `<img src="${url}" alt="">`
        : `<p><a href="${url}">${escapeHtml(att.filePath)}</a></p>`;
    }
    if (extra) updateNote(userId, note.id, { html: note.html + extra });
    if (k.labels?.length) setTags(userId, note.id, k.labels.map((l) => l.name));
    result.notes++;
  }
  return result;
}

function parseFrontMatter(md: string): { meta: Record<string, string>; body: string } {
  const m = md.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/);
  if (!m) return { meta: {}, body: md };
  const meta: Record<string, string> = {};
  for (const line of m[1].split(/\r?\n/)) {
    const i = line.indexOf(":");
    if (i > 0) meta[line.slice(0, i).trim()] = line.slice(i + 1).trim();
  }
  return { meta, body: md.slice(m[0].length) };
}

/** Markdown → HTML de l'éditeur (les cases « - [ ] » deviennent des checklists). */
export function markdownToHtml(md: string): string {
  const html = marked.parse(md, { async: false, gfm: true }) as string;
  return html.replace(/<ul>\s*((?:<li><input[^>]*type="checkbox"[^>]*>[\s\S]*?<\/li>\s*)+)<\/ul>/g, (_all, items: string) => {
    const lis = items.replace(/<li><input([^>]*)>\s*([\s\S]*?)<\/li>/g, (_m, attrs: string, text: string) => {
      const checked = /checked/.test(attrs);
      return `<li data-type="taskItem" data-checked="${checked}"><label><input type="checkbox"${checked ? " checked" : ""}></label><div><p>${text.trim()}</p></div></li>`;
    });
    return `<ul data-type="taskList">${lis}</ul>`;
  });
}

/** Import Markdown : un .md, ou un .zip (dossier Obsidian) dont les sous-dossiers deviennent des dossiers. */
export function importMarkdown(userId: string, fileName: string, data: Uint8Array): ImportResult {
  const decoder = new TextDecoder();
  const files: Record<string, Uint8Array> = fileName.toLowerCase().endsWith(".zip") ? unzipSync(data) : { [fileName]: data };
  const mdFiles = Object.keys(files).filter((n) => /\.(md|markdown|txt)$/i.test(n) && !n.split("/").some((p) => p.startsWith(".")));
  if (mdFiles.length === 0) throw badRequest("Aucun fichier Markdown (.md) trouvé");
  const root = createFolder(userId, { name: "Import Markdown" });
  const folderIds = new Map<string, string>([["", root.id]]);
  const ensureFolder = (dir: string): string => {
    if (folderIds.has(dir)) return folderIds.get(dir)!;
    const parent = dir.includes("/") ? dir.slice(0, dir.lastIndexOf("/")) : "";
    const parentId = ensureFolder(parent);
    const f = createFolder(userId, { name: dir.split("/").pop()!, parentId });
    folderIds.set(dir, f.id);
    return f.id;
  };
  const result: ImportResult = { notes: 0, files: 0, skipped: 0 };
  for (const name of mdFiles) {
    if (files[name].byteLength > MAX_UPLOAD_BYTES) {
      result.skipped++;
      continue;
    }
    const { meta, body } = parseFrontMatter(decoder.decode(files[name]));
    const dir = name.includes("/") ? name.slice(0, name.lastIndexOf("/")) : "";
    const base = name.split("/").pop()!.replace(/\.(md|markdown|txt)$/i, "");
    let title = meta.title ? meta.title.replace(/^"|"$/g, "") : base;
    let text = body;
    const h1 = body.match(/^#\s+(.+)\r?\n/);
    if (!meta.title && h1) {
      title = h1[1].trim();
      text = body.slice(h1[0].length);
    }
    const note: NoteDto = createNote(userId, {
      title,
      html: markdownToHtml(text),
      folderId: ensureFolder(dir),
      pinned: meta.pinned === "true",
    });
    const tags = meta.tags?.replace(/^\[|\]$/g, "").split(",").map((t) => t.trim().replace(/^"|"$/g, "")).filter(Boolean);
    if (tags?.length) setTags(userId, note.id, tags);
    result.notes++;
  }
  return result;
}
