"use client";

import Image from "@tiptap/extension-image";
import { Placeholder } from "@tiptap/extension-placeholder";
import { TaskItem } from "@tiptap/extension-task-item";
import { TaskList } from "@tiptap/extension-task-list";
import { EditorContent, useEditor, type Editor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, formatBytes, linkPreview, NOTE_COLORS, relative, type FileInfo, type Folder, type Note, type Reminder } from "./api";
import { ConfirmDialog, HistoryDialog, ReminderDialog, ShareDialog } from "./dialogs";
import { Icon } from "./icons";
import { useToast } from "./ui";

type Props = {
  noteId: string;
  folders: Folder[];
  onClose: () => void;
  onChanged: (note: Note | null) => void;
};

type SaveState = "saved" | "saving" | "dirty" | "error";

function taskLabels(editor: Editor | null): string[] {
  if (!editor) return [];
  const out: string[] = [];
  editor.state.doc.descendants((node) => {
    if (node.type.name === "taskItem") {
      const t = node.textContent.trim();
      if (t) out.push(t);
    }
  });
  return out;
}

export function NoteEditor({ noteId, folders, onClose, onChanged }: Props) {
  const toast = useToast();
  const [note, setNote] = useState<Note | null>(null);
  const [files, setFiles] = useState<FileInfo[]>([]);
  const [reminders, setReminders] = useState<Reminder[]>([]);
  const [title, setTitle] = useState("");
  const [tagsText, setTagsText] = useState("");
  const [save, setSave] = useState<SaveState>("saved");
  const [dialog, setDialog] = useState<"share" | "reminder" | "history" | "delete" | "colors" | null>(null);
  const baseRef = useRef<string>("");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pending = useRef<{ title?: string; html?: string }>({});
  const fileInput = useRef<HTMLInputElement>(null);
  const imageInput = useRef<HTMLInputElement>(null);
  const readOnly = !note || note.permission === "read" || !!note.deletedAt;

  const flush = useCallback(async () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    const body = pending.current;
    if (body.title === undefined && body.html === undefined) return;
    pending.current = {};
    setSave("saving");
    try {
      const { note: saved } = await api<{ note: Note }>(`/api/notes/${noteId}`, {
        method: "PATCH",
        body: { ...body, baseUpdatedAt: baseRef.current },
      });
      baseRef.current = saved.updatedAt;
      setNote(saved);
      onChanged(saved);
      setSave("saved");
    } catch (e) {
      setSave("error");
      toast((e as Error).message);
    }
  }, [noteId, onChanged, toast]);

  const queue = useCallback(
    (patch: { title?: string; html?: string }) => {
      pending.current = { ...pending.current, ...patch };
      setSave("dirty");
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(flush, 800);
    },
    [flush],
  );

  const upload = useCallback(
    async (file: File): Promise<FileInfo | null> => {
      const form = new FormData();
      form.append("file", file);
      form.append("noteId", noteId);
      try {
        const { file: info } = await api<{ file: FileInfo }>("/api/files", { form });
        setFiles((f) => [...f, info]);
        return info;
      } catch (e) {
        toast((e as Error).message);
        return null;
      }
    },
    [noteId, toast],
  );

  const editor = useEditor({
    immediatelyRender: false,
    // Rafraîchit la barre d'outils (gras actif, lien sous le curseur…) à chaque modification.
    shouldRerenderOnTransaction: true,
    editable: false,
    extensions: [
      StarterKit.configure({ link: { openOnClick: false, autolink: true } }),
      TaskList,
      TaskItem.configure({ nested: true }),
      Image,
      Placeholder.configure({ placeholder: "Écris ta note…" }),
    ],
    editorProps: {
      attributes: { class: "prose", "aria-label": "Contenu de la note" },
      // Note en lecture seule : un clic simple ouvre le lien.
      handleClick: (view, _pos, event) => {
        const href = (event.target as HTMLElement | null)?.closest("a")?.getAttribute("href");
        if (!href || view.editable) return false;
        event.preventDefault();
        window.open(href, "_blank", "noopener,noreferrer");
        return true;
      },
      handlePaste: (_view, event) => {
        const imgs = Array.from(event.clipboardData?.files ?? []).filter((f) => f.type.startsWith("image/"));
        if (!imgs.length) return false;
        imgs.forEach((f) => upload(f).then((info) => info && editorRef.current?.chain().focus().setImage({ src: info.url }).run()));
        return true;
      },
      handleDrop: (_view, event) => {
        const dropped = Array.from((event as DragEvent).dataTransfer?.files ?? []);
        if (!dropped.length) return false;
        event.preventDefault();
        dropped.forEach((f) =>
          upload(f).then((info) => {
            if (!info) return;
            if (info.isImage) editorRef.current?.chain().focus().setImage({ src: info.url }).run();
            else editorRef.current?.chain().focus().insertContent(`<p><a href="${info.url}">${info.name}</a></p>`).run();
          }),
        );
        return true;
      },
    },
    onUpdate: ({ editor: ed }) => queue({ html: ed.getHTML() }),
  });
  const editorRef = useRef<Editor | null>(null);
  useEffect(() => {
    editorRef.current = editor;
  }, [editor]);

  // Chargement de la note (une seule fois par note : onClose/toast passent par une ref)
  const closeRef = useRef(onClose);
  const toastRef = useRef(toast);
  useEffect(() => {
    closeRef.current = onClose;
    toastRef.current = toast;
  }, [onClose, toast]);
  useEffect(() => {
    let cancelled = false;
    api<{ note: Note; files: FileInfo[]; reminders: Reminder[] }>(`/api/notes/${noteId}`).then((d) => {
      if (cancelled) return;
      setNote(d.note);
      setFiles(d.files);
      setReminders(d.reminders);
      setTitle(d.note.title);
      setTagsText(d.note.tags.join(", "));
      baseRef.current = d.note.updatedAt;
    }).catch((e) => {
      toastRef.current(e.message);
      closeRef.current();
    });
    return () => {
      cancelled = true;
    };
  }, [noteId]);

  // Ctrl/Cmd + clic (ou clic molette) sur un lien : ouverture dans un nouvel onglet.
  // Intercepté à l'appui (phase de capture), avant l'éditeur : fiable sur Firefox comme sur Chrome.
  const contentRef = useRef<HTMLDivElement>(null);
  // Survol d'un lien : petite bulle qui montre où il mène.
  const [hoverLink, setHoverLink] = useState<{ href: string; x: number; y: number } | null>(null);
  useEffect(() => {
    const dom = contentRef.current;
    if (!dom) return;
    const over = (e: MouseEvent) => {
      const a = (e.target as HTMLElement | null)?.closest("a");
      const href = a?.getAttribute("href");
      if (!a || !href) return setHoverLink(null);
      const r = a.getBoundingClientRect();
      const box = dom.getBoundingClientRect();
      setHoverLink({ href, x: r.left - box.left, y: r.bottom - box.top + 6 });
    };
    const leave = () => setHoverLink(null);
    dom.addEventListener("mouseover", over);
    dom.addEventListener("mouseleave", leave);
    return () => {
      dom.removeEventListener("mouseover", over);
      dom.removeEventListener("mouseleave", leave);
    };
  }, []);
  useEffect(() => {
    const dom = contentRef.current;
    if (!dom) return;
    const onDown = (e: MouseEvent) => {
      const href = (e.target as HTMLElement | null)?.closest("a")?.getAttribute("href");
      if (!href) return;
      if (e.button === 1 || (e.button === 0 && (e.ctrlKey || e.metaKey))) {
        e.preventDefault();
        e.stopPropagation();
        window.open(href, "_blank", "noopener,noreferrer");
      }
    };
    const block = (e: MouseEvent) => {
      if ((e.ctrlKey || e.metaKey || e.button === 1) && (e.target as HTMLElement | null)?.closest("a")) e.preventDefault();
    };
    dom.addEventListener("mousedown", onDown, true);
    dom.addEventListener("click", block, true);
    dom.addEventListener("auxclick", block, true);
    return () => {
      dom.removeEventListener("mousedown", onDown, true);
      dom.removeEventListener("click", block, true);
      dom.removeEventListener("auxclick", block, true);
    };
  }, []);

  // Contenu chargé une seule fois par note : les sauvegardes ne réécrivent jamais ce que l'utilisateur tape.
  const loadedFor = useRef<string | null>(null);
  useEffect(() => {
    if (!editor || !note) return;
    if (loadedFor.current !== note.id) {
      loadedFor.current = note.id;
      editor.commands.setContent(note.html || "", { emitUpdate: false });
    }
    if (editor.isEditable === readOnly) editor.setEditable(!readOnly, false);
  }, [editor, note, readOnly]);

  // Sauvegarde avant de quitter
  useEffect(() => {
    const before = (e: BeforeUnloadEvent) => {
      if (pending.current.html !== undefined || pending.current.title !== undefined) {
        void flush();
        e.preventDefault();
      }
    };
    window.addEventListener("beforeunload", before);
    return () => window.removeEventListener("beforeunload", before);
  }, [flush]);

  async function close() {
    await flush();
    onClose();
  }

  async function patchMeta(body: Record<string, unknown>) {
    try {
      const { note: saved } = await api<{ note: Note }>(`/api/notes/${noteId}`, { method: "PATCH", body });
      setNote(saved);
      baseRef.current = saved.updatedAt;
      onChanged(saved);
      return saved;
    } catch (e) {
      toast((e as Error).message);
    }
  }

  async function saveTags() {
    const tags = tagsText.split(",").map((t) => t.trim()).filter(Boolean);
    if (note && tags.join(",") !== note.tags.join(",")) {
      const saved = await patchMeta({ tags });
      if (saved) setTagsText(saved.tags.join(", "));
    }
  }

  async function trash() {
    await flush();
    await api(`/api/notes/${noteId}`, { method: "DELETE" });
    toast("Note mise à la corbeille (30 jours)");
    onChanged(null);
    onClose();
  }

  async function restore() {
    const { note: n } = await api<{ note: Note }>(`/api/notes/${noteId}/restore`, { method: "POST" });
    setNote(n);
    onChanged(n);
    toast("Note restaurée");
  }

  async function removeFile(f: FileInfo) {
    await api(`/api/files/${f.id}`, { method: "DELETE" });
    setFiles((list) => list.filter((x) => x.id !== f.id));
  }

  async function refreshReminders() {
    const d = await api<{ reminders: Reminder[] }>(`/api/reminders?noteId=${noteId}`);
    setReminders(d.reminders);
  }

  const isOwner = note?.permission === "owner";
  const ownFolders = folders.filter((f) => f.permission === "owner");
  const tb = (name: string, label: string, run: () => void, on?: boolean) => (
    <button type="button" className={on ? "on" : ""} onClick={run} aria-label={label} title={label} disabled={readOnly}>
      <Icon name={name} />
    </button>
  );

  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div className={`editor-panel${note?.color ? ` c-${note.color}` : ""}`} role="dialog" aria-modal="true" aria-label="Note">
        <div className="editor-head">
          <button className="btn ghost icon" onClick={close} aria-label="Fermer la note"><Icon name="back" /></button>
          <span className="status" aria-live="polite">
            {note?.deletedAt ? "Dans la corbeille" : readOnly ? `Lecture seule · ${note?.ownerName ?? ""}` :
              save === "saving" ? "Enregistrement…" : save === "dirty" ? "Modifications en cours" : save === "error" ? "Échec de l'enregistrement" :
              note ? `Enregistré · ${relative(note.updatedAt)}` : "Chargement…"}
          </span>
          {note && !note.deletedAt && (
            <>
              {note.permission !== "read" && (
                <button className={`btn ghost icon${note.pinned ? " active" : ""}`} onClick={() => patchMeta({ pinned: !note.pinned })} aria-label={note.pinned ? "Désépingler" : "Épingler"} title="Épingler"><Icon name="pin" /></button>
              )}
              {note.permission !== "read" && (
                <button className="btn ghost icon" onClick={() => setDialog(dialog === "colors" ? null : "colors")} aria-label="Couleur" title="Couleur"><Icon name="palette" /></button>
              )}
              <button className={`btn ghost icon${reminders.length ? " active" : ""}`} onClick={() => setDialog("reminder")} aria-label="Rappels" title="Rappels"><Icon name="bell" /></button>
              {isOwner && <button className={`btn ghost icon${note.shared ? " active" : ""}`} onClick={() => setDialog("share")} aria-label="Partager" title="Partager"><Icon name="share" /></button>}
              <button className="btn ghost icon" onClick={() => setDialog("history")} aria-label="Historique" title="Historique"><Icon name="history" /></button>
              <a className="btn ghost icon" href={`/print/${noteId}`} target="_blank" rel="noopener" aria-label="Exporter en PDF" title="Exporter en PDF (impression)"><Icon name="print" /></a>
              {isOwner && <button className="btn ghost icon danger" onClick={() => setDialog("delete")} aria-label="Mettre à la corbeille" title="Corbeille"><Icon name="trash" /></button>}
            </>
          )}
          {note?.deletedAt && <button className="btn primary small" onClick={restore}><Icon name="restore" size={16} /> Restaurer</button>}
        </div>

        {dialog === "colors" && note && (
          <div className="row" style={{ padding: "10px 16px", borderBottom: "1px solid var(--border)" }} role="radiogroup" aria-label="Couleur de la note">
            {NOTE_COLORS.map((c) => (
              <button
                key={c.id ?? "none"}
                className={`swatch${c.id ? ` c-${c.id}` : " none"}${note.color === c.id ? " selected" : ""}`}
                onClick={() => { patchMeta({ color: c.id }); setDialog(null); }}
                aria-label={c.label}
                title={c.label}
                role="radio"
                aria-checked={note.color === c.id}
              />
            ))}
          </div>
        )}

        <div className="editor-body">
          <input
            className="title-input"
            placeholder="Titre"
            value={title}
            readOnly={readOnly}
            aria-label="Titre"
            onChange={(e) => { setTitle(e.target.value); queue({ title: e.target.value }); }}
          />
          {note && (
            <div className="meta-bar">
              {isOwner && !note.deletedAt ? (
                <select className="input" value={note.folderId ?? ""} onChange={(e) => patchMeta({ folderId: e.target.value || null })} aria-label="Dossier">
                  <option value="">Sans dossier</option>
                  {ownFolders.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
                </select>
              ) : note.permission !== "owner" ? (
                <span className="badge">Partagée par {note.ownerName} · {note.permission === "write" ? "modification" : "lecture"}</span>
              ) : null}
              <input
                className="input"
                style={{ flex: 1, minWidth: 160, minHeight: 32, fontSize: 13 }}
                placeholder="Tags, séparés par des virgules"
                value={tagsText}
                onChange={(e) => setTagsText(e.target.value)}
                onBlur={saveTags}
                onKeyDown={(e) => e.key === "Enter" && saveTags()}
                aria-label="Tags"
                disabled={!!note.deletedAt}
              />
              {reminders.map((r) => <span key={r.id} className="badge accent"><Icon name="bell" size={12} /> {new Date(r.dueAt).toLocaleString("fr-FR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</span>)}
            </div>
          )}
          {!readOnly && editor && (
            <div className="toolbar" role="toolbar" aria-label="Mise en forme">
              {tb("bold", "Gras", () => editor.chain().focus().toggleBold().run(), editor.isActive("bold"))}
              {tb("italic", "Italique", () => editor.chain().focus().toggleItalic().run(), editor.isActive("italic"))}
              {tb("h1", "Titre 1", () => editor.chain().focus().toggleHeading({ level: 1 }).run(), editor.isActive("heading", { level: 1 }))}
              {tb("h2", "Titre 2", () => editor.chain().focus().toggleHeading({ level: 2 }).run(), editor.isActive("heading", { level: 2 }))}
              <span className="sep" />
              {tb("checklist", "Checklist", () => editor.chain().focus().toggleTaskList().run(), editor.isActive("taskList"))}
              {tb("list", "Liste à puces", () => editor.chain().focus().toggleBulletList().run(), editor.isActive("bulletList"))}
              {tb("ordered", "Liste numérotée", () => editor.chain().focus().toggleOrderedList().run(), editor.isActive("orderedList"))}
              {tb("quote", "Citation", () => editor.chain().focus().toggleBlockquote().run(), editor.isActive("blockquote"))}
              {tb("code", "Bloc de code", () => editor.chain().focus().toggleCodeBlock().run(), editor.isActive("codeBlock"))}
              <span className="sep" />
              {tb("link", "Lien (Ctrl + clic sur un lien pour l'ouvrir)", () => {
                const prev = editor.getAttributes("link").href as string | undefined;
                const url = window.prompt("Adresse du lien", prev ?? "https://");
                if (url === null) return;
                if (url === "") editor.chain().focus().unsetLink().run();
                else editor.chain().focus().extendMarkRange("link").setLink({ href: url }).run();
              }, editor.isActive("link"))}
              {editor.isActive("link") && (
                <button
                  type="button"
                  className="on"
                  style={{ paddingInline: 10, gap: 6, fontSize: 13 }}
                  onClick={() => window.open(editor.getAttributes("link").href as string, "_blank", "noopener,noreferrer")}
                  title={`Ouvrir ${editor.getAttributes("link").href as string}`}
                  aria-label={`Ouvrir le lien ${editor.getAttributes("link").href as string}`}
                >
                  ↗ {linkPreview((editor.getAttributes("link").href as string) ?? "")}
                </button>
              )}
              <button type="button" onClick={() => imageInput.current?.click()} aria-label="Image" title="Image"><Icon name="image" /></button>
              <button type="button" onClick={() => fileInput.current?.click()} aria-label="Pièce jointe (25 Mo max)" title="Pièce jointe (25 Mo max)"><Icon name="attach" /></button>
            </div>
          )}
          <div ref={contentRef} style={{ position: "relative" }}>
            <EditorContent editor={editor} />
            {hoverLink && (
              <div className="link-bubble" style={{ left: hoverLink.x, top: hoverLink.y }} role="tooltip">
                <span className="link-url">↗ {linkPreview(hoverLink.href)}</span>
                <span className="muted">{readOnly ? "clic pour ouvrir" : "Ctrl + clic pour ouvrir"}</span>
              </div>
            )}
          </div>
          <input ref={imageInput} type="file" accept="image/*" hidden onChange={async (e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (!f) return;
            const info = await upload(f);
            if (info) editor?.chain().focus().setImage({ src: info.url }).run();
          }} />
          <input ref={fileInput} type="file" hidden onChange={async (e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (f) await upload(f);
          }} />
          {files.length > 0 && (
            <div className="attachments">
              <b className="small-text">Pièces jointes</b>
              {files.map((f) => (
                <div className="attachment" key={f.id}>
                  <Icon name={f.isImage ? "image" : "attach"} size={16} />
                  <a href={f.url} target="_blank" rel="noopener">{f.name}</a>
                  <span className="muted small-text">{formatBytes(f.size)}</span>
                  {!readOnly && <button className="btn ghost small danger" onClick={() => removeFile(f)} aria-label={`Supprimer ${f.name}`}><Icon name="close" size={14} /></button>}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {dialog === "share" && note && <ShareDialog target={{ noteId }} title={note.title} onClose={() => { setDialog(null); patchMeta({}); }} />}
      {dialog === "reminder" && note && <ReminderDialog note={note} tasks={taskLabels(editor)} onClose={() => setDialog(null)} onChange={refreshReminders} />}
      {dialog === "history" && note && (
        <HistoryDialog
          noteId={noteId}
          canRestore={note.permission !== "read" && !note.deletedAt}
          onClose={() => setDialog(null)}
          onRestored={(n) => {
            setNote(n); setTitle(n.title); editor?.commands.setContent(n.html, { emitUpdate: false }); baseRef.current = n.updatedAt; onChanged(n); setDialog(null);
            // Les pièces jointes de la version reviennent aussi.
            api<{ files: FileInfo[] }>(`/api/notes/${noteId}`).then((d) => setFiles(d.files));
          }}
        />
      )}
      {dialog === "delete" && (
        <ConfirmDialog
          title="Mettre à la corbeille ?"
          message={note?.shared ? "Cette note est partagée : elle disparaîtra aussi chez les autres. Tu pourras la restaurer pendant 30 jours." : "Tu pourras la restaurer pendant 30 jours. Ses rappels seront annulés."}
          confirm="Mettre à la corbeille"
          danger
          onClose={() => setDialog(null)}
          onConfirm={trash}
        />
      )}
    </div>
  );
}
