"use client";

/** Types partagés avec l'API (copie volontaire : le client ne doit pas importer le code serveur). */
export type User = {
  id: string;
  username: string;
  display_name: string;
  is_admin: number;
  totp_enabled: number;
  theme: "auto" | "light" | "dark";
  map_limit: number;
};

export type Permission = "owner" | "write" | "read";

export type Note = {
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

export type Folder = {
  id: string;
  name: string;
  parentId: string | null;
  ownerId: string;
  ownerName: string;
  permission: Permission;
  shared: boolean;
};

export type Tag = { name: string; count: number };

export type Reminder = {
  id: string;
  noteId: string;
  noteTitle: string;
  taskLabel: string | null;
  dueAt: string;
  repeat: "none" | "daily" | "weekly" | "monthly";
  done: boolean;
};

export type FileInfo = { id: string; name: string; mime: string; size: number; url: string; isImage: boolean };

export class ApiError extends Error {
  constructor(public status: number, message: string, public code?: string) {
    super(message);
  }
}

export async function api<T = unknown>(path: string, opts: { method?: string; body?: unknown; form?: FormData } = {}): Promise<T> {
  const res = await fetch(path, {
    method: opts.method ?? (opts.body || opts.form ? "POST" : "GET"),
    headers: opts.body !== undefined ? { "Content-Type": "application/json" } : undefined,
    body: opts.form ?? (opts.body !== undefined ? JSON.stringify(opts.body) : undefined),
    credentials: "same-origin",
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, data.error ?? `Erreur ${res.status}`, data.code);
  return data as T;
}

export const NOTE_COLORS = [
  { id: null, label: "Aucune" },
  { id: "coral", label: "Corail" },
  { id: "yellow", label: "Jaune" },
  { id: "green", label: "Vert" },
  { id: "teal", label: "Sarcelle" },
  { id: "blue", label: "Bleu" },
  { id: "purple", label: "Violet" },
  { id: "pink", label: "Rose" },
  { id: "gray", label: "Gris" },
] as const;

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} o`;
  if (n < 1024 ** 2) return `${(n / 1024).toFixed(0)} Ko`;
  if (n < 1024 ** 3) return `${(n / 1024 ** 2).toFixed(1)} Mo`;
  return `${(n / 1024 ** 3).toFixed(2)} Go`;
}

export function formatDate(iso: string, withTime = true): string {
  const d = new Date(iso);
  return d.toLocaleString("fr-FR", withTime
    ? { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }
    : { day: "numeric", month: "short", year: "numeric" });
}

export function relative(iso: string): string {
  const diff = Date.now() - Date.parse(iso);
  const min = Math.round(diff / 60_000);
  if (min < 1) return "à l'instant";
  if (min < 60) return `il y a ${min} min`;
  const h = Math.round(min / 60);
  if (h < 24) return `il y a ${h} h`;
  const d = Math.round(h / 24);
  if (d < 7) return `il y a ${d} j`;
  return formatDate(iso, false);
}

export const REPEAT_LABELS: Record<Reminder["repeat"], string> = {
  none: "Une fois",
  daily: "Tous les jours",
  weekly: "Toutes les semaines",
  monthly: "Tous les mois",
};

/** Aperçu court de la destination d'un lien : « example.org/page » (ou « pièce jointe »). */
export function linkPreview(href: string): string {
  if (href.startsWith("/api/files/")) return "pièce jointe";
  try {
    const u = new URL(href, "http://local");
    if (u.protocol === "mailto:") return href.slice(7);
    const host = u.hostname.replace(/^www\./, "");
    const path = (u.pathname + u.search).replace(/\/$/, "");
    const full = host + path;
    return full.length > 42 ? `${full.slice(0, 40)}…` : full;
  } catch {
    return href.length > 42 ? `${href.slice(0, 40)}…` : href;
  }
}

/** Découpe un texte en morceaux { text, hit } selon les mots recherchés (sans tenir compte des accents ni de la casse). */
export function splitHighlight(text: string, query: string): { text: string; hit: boolean }[] {
  const fold = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  const words = query.split(/\s+/).map((w) => fold(w.replace(/"/g, ""))).filter(Boolean);
  if (!words.length || !text) return [{ text, hit: false }];
  // Index caractère par caractère entre le texte replié et l'original (les accents décomposés sont retirés).
  let folded = "";
  const map: number[] = [];
  for (let i = 0; i < text.length; i++) {
    const f = fold(text[i]);
    for (let k = 0; k < f.length; k++) {
      folded += f[k];
      map.push(i);
    }
  }
  const marks = new Array<boolean>(text.length).fill(false);
  for (const w of words) {
    // Comme la recherche plein texte : le mot doit commencer un mot du texte (préfixe).
    const re = new RegExp(`(^|[^\\p{L}\\p{N}])(${w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")})`, "gu");
    for (const m of folded.matchAll(re)) {
      const start = m.index! + m[1].length;
      for (let k = start; k < start + m[2].length; k++) marks[map[k]] = true;
    }
  }
  const out: { text: string; hit: boolean }[] = [];
  for (let i = 0; i < text.length; i++) {
    const last = out[out.length - 1];
    if (last && last.hit === marks[i]) last.text += text[i];
    else out.push({ text: text[i], hit: marks[i] });
  }
  return out;
}

/** Aperçu d'une note : le début, ou un extrait autour du premier mot trouvé s'il est plus loin. */
export function previewAround(text: string, query: string, max = 400): string {
  if (text.length <= max || !query.trim()) return text.slice(0, max);
  const first = splitHighlight(text, query).reduce<{ pos: number; found: number }>(
    (acc, part) => (acc.found < 0 && part.hit ? { pos: acc.pos, found: acc.pos } : { pos: acc.pos + part.text.length, found: acc.found }),
    { pos: 0, found: -1 },
  ).found;
  if (first < max - 60) return text.slice(0, max);
  const start = Math.max(0, first - 80);
  return `…${text.slice(start, start + max)}`;
}
