"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AdminPage } from "./Admin";
import { api, previewAround, relative, splitHighlight, type Folder, type Note, type Tag, type User } from "./api";
import { LoginScreen, SetupScreen } from "./Auth";
import { ConfirmDialog, PromptDialog, ShareDialog } from "./dialogs";
import { Icon } from "./icons";
import { MapView } from "./MapView";
import { NoteEditor } from "./NoteEditor";
import { SettingsPage } from "./Settings";
import { Logo, ToastContext, Wordmark } from "./ui";

type View =
  | { kind: "all" }
  | { kind: "pinned" }
  | { kind: "reminders" }
  | { kind: "shared" }
  | { kind: "trash" }
  | { kind: "folder"; id: string }
  | { kind: "tag"; name: string }
  | { kind: "map" }
  | { kind: "settings" }
  | { kind: "admin" };

function applyTheme(theme: User["theme"] | undefined) {
  const root = document.documentElement;
  if (!theme || theme === "auto") delete root.dataset.theme;
  else root.dataset.theme = theme;
}

export default function App() {
  const [state, setState] = useState<"loading" | "setup" | "login" | "app">("loading");
  const [user, setUser] = useState<User | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    api<{ setupNeeded: boolean; user: User | null }>("/api/auth/status").then((s) => {
      if (s.setupNeeded) setState("setup");
      else if (s.user) {
        setUser(s.user);
        setState("app");
      } else setState("login");
    }).catch(() => setState("login"));
  }, []);

  useEffect(() => applyTheme(user?.theme), [user?.theme]);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((t) => (t === msg ? null : t)), 3500);
  }, []);

  const signedIn = (u: User) => {
    setUser(u);
    setState("app");
  };

  return (
    <ToastContext.Provider value={showToast}>
      {state === "loading" && <div className="auth-page"><Logo size={64} /></div>}
      {state === "setup" && <SetupScreen onDone={signedIn} />}
      {state === "login" && <LoginScreen onDone={signedIn} />}
      {state === "app" && user && (
        <Shell
          user={user}
          onUser={setUser}
          onLogout={async () => {
            await api("/api/auth/logout", { method: "POST" });
            setUser(null);
            setState("login");
          }}
        />
      )}
      {toast && <div className="toast" role="status">{toast}</div>}
    </ToastContext.Provider>
  );
}

const TITLES: Record<string, string> = {
  all: "Toutes les notes", pinned: "Épinglées", reminders: "Avec rappel", shared: "Partagées avec moi",
  trash: "Corbeille", map: "Carte", settings: "Réglages", admin: "Administration",
};

function Shell({ user, onUser, onLogout }: { user: User; onUser: (u: User) => void; onLogout: () => void }) {
  const [view, setView] = useState<View>({ kind: "all" });
  const [notes, setNotes] = useState<Note[]>([]);
  const [folders, setFolders] = useState<Folder[]>([]);
  const [tags, setTags] = useState<Tag[]>([]);
  const [q, setQ] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [folderDialog, setFolderDialog] = useState<{ mode: "create" | "rename" | "share" | "delete"; folder?: Folder; parentId?: string | null } | null>(null);
  const [emptyTrash, setEmptyTrash] = useState(false);
  const [mapKey, setMapKey] = useState(0);

  const isNotesView = !["settings", "admin", "map"].includes(view.kind);

  const loadSide = useCallback(async () => {
    const [f, t] = await Promise.all([api<{ folders: Folder[] }>("/api/folders"), api<{ tags: Tag[] }>("/api/tags")]);
    setFolders(f.folders);
    setTags(t.tags);
  }, []);

  const loadNotes = useCallback(async () => {
    if (!isNotesView) return;
    const p = new URLSearchParams();
    if (q.trim()) p.set("q", q.trim());
    if (view.kind === "pinned") p.set("pinned", "1");
    if (view.kind === "folder") p.set("folder", view.id);
    if (view.kind === "tag") p.set("tag", view.name);
    if (["trash", "shared", "reminders"].includes(view.kind)) p.set("view", view.kind);
    const d = await api<{ notes: Note[] }>(`/api/notes?${p}`);
    setNotes(d.notes);
    setLoading(false);
  }, [isNotesView, q, view]);

  useEffect(() => {
    const t = setTimeout(loadSide, 0);
    return () => clearTimeout(t);
  }, [loadSide]);

  useEffect(() => {
    const t = setTimeout(loadNotes, q ? 250 : 0);
    return () => clearTimeout(t);
  }, [loadNotes, q]);

  // Rafraîchit quand l'onglet revient au premier plan (modifs faites ailleurs) et après un import.
  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState === "visible") {
        loadNotes();
        loadSide();
      }
    };
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("tan:refresh", refresh);
    return () => {
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("tan:refresh", refresh);
    };
  }, [loadNotes, loadSide]);

  async function newNote() {
    const folderId = view.kind === "folder" ? view.id : null;
    const { note } = await api<{ note: Note }>("/api/notes", {
      body: { title: "", html: "", folderId, pinned: view.kind === "pinned", tags: view.kind === "tag" ? [view.name] : [] },
    });
    if (!["folder", "pinned", "tag", "all"].includes(view.kind)) setView({ kind: "all" });
    setNotes((n) => [note, ...n]);
    setOpenId(note.id);
  }

  const openIdRef = useRef(openId);
  useEffect(() => {
    openIdRef.current = openId;
  }, [openId]);
  const onChanged = useCallback((n: Note | null) => {
    if (!n) {
      setNotes((list) => list.filter((x) => x.id !== openIdRef.current));
    } else {
      setNotes((list) => list.map((x) => (x.id === n.id ? n : x)));
    }
  }, []);

  const title =
    view.kind === "folder" ? folders.find((f) => f.id === view.id)?.name ?? "Dossier" :
    view.kind === "tag" ? `#${view.name}` : TITLES[view.kind];

  const tree = useMemo(() => {
    const children = new Map<string | null, Folder[]>();
    for (const f of folders) {
      const list = children.get(f.parentId) ?? [];
      list.push(f);
      children.set(f.parentId, list);
    }
    const out: { folder: Folder; depth: number }[] = [];
    const walk = (parent: string | null, depth: number) => {
      for (const f of children.get(parent) ?? []) {
        out.push({ folder: f, depth });
        walk(f.id, depth + 1);
      }
    };
    walk(null, 0);
    return out;
  }, [folders]);

  const go = (v: View) => {
    setView(v);
    setMenuOpen(false);
    setLoading(true);
  };
  const nav = (v: View, icon: string, label: string, active: boolean, extra?: React.ReactNode) => (
    <button className={`nav-item${active ? " active" : ""}`} onClick={() => go(v)} aria-current={active ? "page" : undefined}>
      <Icon name={icon} /> <span className="name">{label}</span>{extra}
    </button>
  );
  const pinned = notes.filter((n) => n.pinned);
  const others = notes.filter((n) => !n.pinned);
  const currentFolder = view.kind === "folder" ? folders.find((f) => f.id === view.id) : undefined;

  return (
    <div className="shell">
      <aside className={`sidebar${menuOpen ? " open" : ""}`} aria-label="Navigation">
        <div className="brand"><Logo size={32} /><Wordmark /></div>
        {nav({ kind: "all" }, "notes", "Toutes les notes", view.kind === "all")}
        {nav({ kind: "pinned" }, "pin", "Épinglées", view.kind === "pinned")}
        {nav({ kind: "reminders" }, "bell", "Rappels", view.kind === "reminders")}
        {nav({ kind: "shared" }, "share", "Partagées avec moi", view.kind === "shared")}
        {nav({ kind: "map" }, "map", "Carte", view.kind === "map")}

        <div className="nav-section">Dossiers
          <button onClick={() => setFolderDialog({ mode: "create", parentId: null })} aria-label="Nouveau dossier" title="Nouveau dossier"><Icon name="plus" size={16} /></button>
        </div>
        {tree.map(({ folder, depth }) => (
          <div className="folder-row" key={folder.id} style={{ paddingLeft: depth * 14 }}>
            {nav({ kind: "folder", id: folder.id }, "folder", folder.name, view.kind === "folder" && view.id === folder.id,
              folder.shared || folder.permission !== "owner" ? <span className="count"><Icon name="share" size={13} /></span> : null)}
          </div>
        ))}
        {tree.length === 0 && <p className="muted small-text" style={{ padding: "0 10px", margin: 0 }}>Aucun dossier</p>}

        {tags.length > 0 && <div className="nav-section">Tags</div>}
        {tags.map((t) => (
          <div className="folder-row" key={t.name}>
            {nav({ kind: "tag", name: t.name }, "tag", t.name, view.kind === "tag" && view.name === t.name, <span className="count">{t.count}</span>)}
          </div>
        ))}

        <div className="bottom">
          {nav({ kind: "trash" }, "trash", "Corbeille", view.kind === "trash")}
          {nav({ kind: "settings" }, "settings", "Réglages", view.kind === "settings")}
          {!!user.is_admin && nav({ kind: "admin" }, "users", "Administration", view.kind === "admin")}
          <button className="nav-item" onClick={onLogout}><Icon name="logout" /> Déconnexion <span className="count">{user.display_name}</span></button>
        </div>
      </aside>

      <main className="main" onClick={() => menuOpen && setMenuOpen(false)}>
        <div className="topbar">
          <button className="btn ghost icon mobile-menu" onClick={(e) => { e.stopPropagation(); setMenuOpen(true); }} aria-label="Menu"><Icon name="menu" /></button>
          <h2>{title}</h2>
          {isNotesView && (
            <>
              <div className="search">
                <Icon name="search" />
                <input className="input" type="search" placeholder="Rechercher dans les notes…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Rechercher" />
              </div>
              {currentFolder?.permission === "owner" && (
                <>
                  <button className="btn" onClick={() => setFolderDialog({ mode: "share", folder: currentFolder })}><Icon name="share" /> Partager</button>
                  <button className="btn ghost icon" title="Sous-dossier" aria-label="Nouveau sous-dossier" onClick={() => setFolderDialog({ mode: "create", parentId: currentFolder.id })}><Icon name="plus" /></button>
                  <button className="btn ghost icon" title="Renommer" aria-label="Renommer le dossier" onClick={() => setFolderDialog({ mode: "rename", folder: currentFolder })}><Icon name="more" /></button>
                  <button className="btn ghost icon danger" title="Supprimer le dossier" aria-label="Supprimer le dossier" onClick={() => setFolderDialog({ mode: "delete", folder: currentFolder })}><Icon name="trash" /></button>
                </>
              )}
              {view.kind === "trash" ? (
                notes.length > 0 && <button className="btn danger" onClick={() => setEmptyTrash(true)}>Vider la corbeille</button>
              ) : (currentFolder?.permission ?? "owner") !== "read" && view.kind !== "shared" && (
                <button className="btn primary" onClick={newNote}><Icon name="plus" /> Nouvelle note</button>
              )}
            </>
          )}
        </div>

        {view.kind === "settings" && <SettingsPage user={user} onUser={onUser} />}
        {view.kind === "admin" && user.is_admin && <AdminPage />}
        {view.kind === "map" && <MapView key={mapKey} onOpen={setOpenId} />}

        {isNotesView && (
          <>
            {view.kind === "trash" && <p className="muted small-text" style={{ marginTop: -8 }}>Les notes sont supprimées définitivement au bout de 30 jours.</p>}
            {!loading && notes.length === 0 ? (
              <div className="empty">
                <Icon name="notes" size={40} />
                <p>{q ? "Aucune note ne correspond à ta recherche." : view.kind === "trash" ? "La corbeille est vide." : "Aucune note ici pour l'instant."}</p>
              </div>
            ) : (
              <>
                {pinned.length > 0 && others.length > 0 && view.kind !== "pinned" && <p className="nav-section" style={{ padding: 0 }}>Épinglées</p>}
                {view.kind !== "pinned" && pinned.length > 0 && <NotesGrid notes={pinned} q={q} onOpen={setOpenId} />}
                {pinned.length > 0 && others.length > 0 && view.kind !== "pinned" && <p className="nav-section" style={{ padding: 0, marginTop: 24 }}>Autres</p>}
                <NotesGrid notes={view.kind === "pinned" ? pinned : others} q={q} onOpen={setOpenId} />
              </>
            )}
          </>
        )}
      </main>

      {openId && (
        <NoteEditor
          key={openId}
          noteId={openId}
          folders={folders}
          onClose={() => { setOpenId(null); loadNotes(); loadSide(); if (view.kind === "map") setMapKey((k) => k + 1); }}
          onChanged={onChanged}
        />
      )}

      {folderDialog?.mode === "create" && (
        <PromptDialog title={folderDialog.parentId ? "Nouveau sous-dossier" : "Nouveau dossier"} label="Nom" confirm="Créer" onClose={() => setFolderDialog(null)}
          onSubmit={async (name) => { const { folder } = await api<{ folder: Folder }>("/api/folders", { body: { name, parentId: folderDialog.parentId } }); await loadSide(); go({ kind: "folder", id: folder.id }); }} />
      )}
      {folderDialog?.mode === "rename" && folderDialog.folder && (
        <PromptDialog title="Renommer le dossier" label="Nom" initial={folderDialog.folder.name} confirm="Renommer" onClose={() => setFolderDialog(null)}
          onSubmit={async (name) => { await api(`/api/folders/${folderDialog.folder!.id}`, { method: "PATCH", body: { name } }); await loadSide(); }} />
      )}
      {folderDialog?.mode === "share" && folderDialog.folder && (
        <ShareDialog target={{ folderId: folderDialog.folder.id }} title={folderDialog.folder.name} onClose={() => { setFolderDialog(null); loadSide(); }} />
      )}
      {folderDialog?.mode === "delete" && folderDialog.folder && (
        <ConfirmDialog title="Supprimer le dossier ?" message="Ses notes (et celles des sous-dossiers) iront à la corbeille pendant 30 jours." confirm="Supprimer" danger onClose={() => setFolderDialog(null)}
          onConfirm={async () => { await api(`/api/folders/${folderDialog.folder!.id}`, { method: "DELETE" }); await loadSide(); go({ kind: "all" }); }} />
      )}
      {emptyTrash && (
        <ConfirmDialog title="Vider la corbeille ?" message="Les notes seront supprimées définitivement, avec leurs pièces jointes." confirm="Vider" danger onClose={() => setEmptyTrash(false)}
          onConfirm={async () => { await api("/api/trash", { method: "DELETE" }); await loadNotes(); }} />
      )}
    </div>
  );
}

/** Texte avec les mots recherchés surlignés. */
function Highlight({ text, q }: { text: string; q: string }) {
  if (!q.trim()) return <>{text}</>;
  return <>{splitHighlight(text, q).map((p, i) => (p.hit ? <mark key={i} className="hl">{p.text}</mark> : p.text))}</>;
}

function NotesGrid({ notes, q, onOpen }: { notes: Note[]; q: string; onOpen: (id: string) => void }) {
  if (notes.length === 0) return null;
  return (
    <div className="notes-grid">
      {notes.map((n) => (
        <button key={n.id} className={`note-card${n.color ? ` c-${n.color}` : ""}${n.pinned ? " pinned" : ""}`} onClick={() => onOpen(n.id)}>
          <h3>{n.pinned && <span className="pin"><Icon name="pin" size={15} /></span>}{n.title ? <span><Highlight text={n.title} q={q} /></span> : <span className="muted">Sans titre</span>}</h3>
          {n.text && <p className="preview"><Highlight text={previewAround(n.text, q)} q={q} /></p>}
          <div className="meta">
            {n.permission !== "owner" && <span className="badge">{n.ownerName}</span>}
            {n.shared && n.permission === "owner" && <span className="badge"><Icon name="share" size={12} /> partagée</span>}
            {n.tags.slice(0, 3).map((t) => <span key={t} className="badge">#{t}</span>)}
            <span className="muted small-text" style={{ marginLeft: "auto" }}>{relative(n.deletedAt ?? n.updatedAt)}</span>
          </div>
        </button>
      ))}
    </div>
  );
}
