"use client";

/** Types partagés avec l'API (copie volontaire : le client ne doit pas importer le code serveur). */
export type User = {
  id: string;
  username: string;
  display_name: string;
  is_admin: number;
  totp_enabled: number;
  theme: "auto" | "light" | "dark";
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
