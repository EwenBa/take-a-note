"use client";

import { useCallback, useEffect, useState } from "react";
import { api, formatDate, REPEAT_LABELS, type Note, type Reminder } from "./api";
import { Icon } from "./icons";
import { Modal, useToast } from "./ui";

type Share = { id: string; username: string; displayName: string; permission: "read" | "write" };

/** Partage d'une note ou d'un dossier entier, en lecture ou en modification. */
export function ShareDialog({ target, title, onClose }: { target: { noteId?: string; folderId?: string }; title: string; onClose: () => void }) {
  const toast = useToast();
  const [shares, setShares] = useState<Share[]>([]);
  const [users, setUsers] = useState<{ username: string; displayName: string }[]>([]);
  const [username, setUsername] = useState("");
  const [permission, setPermission] = useState<"read" | "write">("read");
  const [error, setError] = useState("");
  const query = target.noteId ? `noteId=${target.noteId}` : `folderId=${target.folderId}`;

  const load = useCallback(async () => {
    const data = await api<{ shares: Share[]; users: { username: string; displayName: string }[] }>(`/api/shares?${query}`);
    setShares(data.shares);
    setUsers(data.users);
  }, [query]);

  useEffect(() => {
    const t = setTimeout(() => load().catch((e) => setError(e.message)), 0);
    return () => clearTimeout(t);
  }, [load]);

  async function add() {
    setError("");
    if (!username) return;
    try {
      const data = await api<{ shares: Share[] }>("/api/shares", { body: { ...target, username, permission } });
      setShares(data.shares);
      setUsername("");
      toast("Partage enregistré");
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function remove(id: string) {
    await api(`/api/shares/${id}`, { method: "DELETE" });
    setShares((s) => s.filter((x) => x.id !== id));
  }

  async function change(s: Share, perm: "read" | "write") {
    const data = await api<{ shares: Share[] }>("/api/shares", { body: { ...target, username: s.username, permission: perm } });
    setShares(data.shares);
  }

  const available = users.filter((u) => !shares.some((s) => s.username === u.username));

  return (
    <Modal title={`Partager « ${title || "Sans titre"} »`} onClose={onClose}>
      {target.folderId && <p className="muted small-text" style={{ margin: 0 }}>Toutes les notes du dossier (et celles ajoutées plus tard) seront partagées.</p>}
      <div className="row">
        <select className="input" style={{ flex: 1, minWidth: 160 }} value={username} onChange={(e) => setUsername(e.target.value)} aria-label="Personne">
          <option value="">Choisir une personne…</option>
          {available.map((u) => <option key={u.username} value={u.username}>{u.displayName} ({u.username})</option>)}
        </select>
        <select className="input" style={{ width: "auto" }} value={permission} onChange={(e) => setPermission(e.target.value as "read" | "write")} aria-label="Droit">
          <option value="read">Lecture</option>
          <option value="write">Modification</option>
        </select>
        <button className="btn primary" onClick={add} disabled={!username}>Partager</button>
      </div>
      {error && <p className="error">{error}</p>}
      {shares.length > 0 ? (
        <div className="list">
          {shares.map((s) => (
            <div className="list-item" key={s.id}>
              <span className="grow"><b>{s.displayName}</b> <span className="muted small-text">{s.username}</span></span>
              <select className="input" style={{ width: "auto", minHeight: 32 }} value={s.permission} onChange={(e) => change(s, e.target.value as "read" | "write")} aria-label={`Droit de ${s.displayName}`}>
                <option value="read">Lecture</option>
                <option value="write">Modification</option>
              </select>
              <button className="btn ghost small danger" onClick={() => remove(s.id)}>Retirer</button>
            </div>
          ))}
        </div>
      ) : (
        <p className="muted small-text" style={{ margin: 0 }}>Pas encore partagé.</p>
      )}
    </Modal>
  );
}

function toLocalInput(iso: string): string {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** Rappels d'une note : date/heure, récurrence, éventuellement sur un élément de la checklist. */
export function ReminderDialog({ note, tasks, onClose, onChange }: { note: Note; tasks: string[]; onClose: () => void; onChange?: () => void }) {
  const toast = useToast();
  const [reminders, setReminders] = useState<Reminder[]>([]);
  const [dueAt, setDueAt] = useState(() => {
    const inOneHour = new Date(Date.now() + 60 * 60_000);
    inOneHour.setMinutes(0, 0, 0);
    return toLocalInput(inOneHour.toISOString());
  });
  const [repeat, setRepeat] = useState<Reminder["repeat"]>("none");
  const [task, setTask] = useState("");
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    const data = await api<{ reminders: Reminder[] }>(`/api/reminders?noteId=${note.id}`);
    setReminders(data.reminders);
  }, [note.id]);

  useEffect(() => {
    const t = setTimeout(() => load().catch((e) => setError(e.message)), 0);
    return () => clearTimeout(t);
  }, [load]);

  async function add() {
    setError("");
    try {
      await api("/api/reminders", { body: { noteId: note.id, dueAt: new Date(dueAt).toISOString(), repeat, taskLabel: task || undefined } });
      await load();
      onChange?.();
      toast("Rappel ajouté — il sonnera sur ton téléphone");
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function act(id: string, body: Record<string, unknown>) {
    await api(`/api/reminders/${id}`, { method: "PATCH", body });
    await load();
    onChange?.();
  }

  async function remove(id: string) {
    await api(`/api/reminders/${id}`, { method: "DELETE" });
    await load();
    onChange?.();
  }

  return (
    <Modal title="Rappels" onClose={onClose}>
      <div className="stack">
        <div className="row">
          <label className="field" style={{ flex: 1, minWidth: 200 }}><span>Date et heure</span>
            <input className="input" type="datetime-local" value={dueAt} onChange={(e) => setDueAt(e.target.value)} />
          </label>
          <label className="field" style={{ minWidth: 170 }}><span>Répétition</span>
            <select className="input" value={repeat} onChange={(e) => setRepeat(e.target.value as Reminder["repeat"])}>
              {Object.entries(REPEAT_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </label>
        </div>
        {tasks.length > 0 && (
          <label className="field"><span>Sur un élément de la checklist (facultatif)</span>
            <select className="input" value={task} onChange={(e) => setTask(e.target.value)}>
              <option value="">Toute la note</option>
              {tasks.map((t, i) => <option key={`${t}-${i}`} value={t}>{t}</option>)}
            </select>
          </label>
        )}
        <button className="btn primary" onClick={add}><Icon name="bell" /> Ajouter le rappel</button>
        {error && <p className="error">{error}</p>}
      </div>
      {reminders.length > 0 && (
        <div className="list">
          {reminders.map((r) => (
            <div className="list-item" key={r.id}>
              <span className="grow">
                <b>{formatDate(r.dueAt)}</b> <span className="muted small-text">· {REPEAT_LABELS[r.repeat]}</span>
                {r.taskLabel && <><br /><span className="small-text">☐ {r.taskLabel}</span></>}
              </span>
              <button className="btn small" onClick={() => act(r.id, { action: "snooze", minutes: 60 })}>+1 h</button>
              <button className="btn small" onClick={() => act(r.id, { action: "snooze", minutes: "tomorrow" })}>Demain</button>
              <button className="btn small" onClick={() => act(r.id, { action: "done" })}>Fait</button>
              <button className="btn ghost small danger" onClick={() => remove(r.id)} aria-label="Supprimer le rappel"><Icon name="trash" size={16} /></button>
            </div>
          ))}
        </div>
      )}
      <p className="muted small-text" style={{ margin: 0 }}>Les rappels sont personnels : sur une note partagée, seul toi les reçois.</p>
    </Modal>
  );
}

type Version = { id: string; title: string; html: string; createdAt: string; author: string | null };

/** Historique : versions des 30 derniers jours, restaurables. */
export function HistoryDialog({ noteId, canRestore, onClose, onRestored }: { noteId: string; canRestore: boolean; onClose: () => void; onRestored: (n: Note) => void }) {
  const [versions, setVersions] = useState<Version[] | null>(null);
  const [selected, setSelected] = useState<Version | null>(null);
  const toast = useToast();

  useEffect(() => {
    api<{ versions: Version[] }>(`/api/notes/${noteId}/versions`).then((d) => {
      setVersions(d.versions);
      setSelected(d.versions[0] ?? null);
    });
  }, [noteId]);

  async function restore(v: Version) {
    const { note } = await api<{ note: Note }>(`/api/notes/${noteId}/versions`, { body: { versionId: v.id } });
    toast("Version restaurée");
    onRestored(note);
  }

  return (
    <Modal title="Historique (30 jours)" onClose={onClose} wide>
      {versions === null ? <p className="muted">Chargement…</p> : versions.length === 0 ? (
        <p className="muted">Aucune ancienne version pour l&apos;instant.</p>
      ) : (
        <div className="row" style={{ alignItems: "stretch" }}>
          <div className="list" style={{ width: 220, flexShrink: 0, maxHeight: 340, overflowY: "auto" }}>
            {versions.map((v) => (
              <button key={v.id} className={`nav-item${selected?.id === v.id ? " active" : ""}`} style={{ borderRadius: 0 }} onClick={() => setSelected(v)}>
                <span>{formatDate(v.createdAt)}<br /><span className="muted small-text">{v.author ?? "?"}</span></span>
              </button>
            ))}
          </div>
          {selected && (
            <div className="stack" style={{ flex: 1, minWidth: 240 }}>
              <b>{selected.title || "Sans titre"}</b>
              <div className="version-preview prose" dangerouslySetInnerHTML={{ __html: selected.html }} />
              {canRestore && <button className="btn primary" onClick={() => restore(selected)}><Icon name="restore" /> Restaurer cette version</button>}
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}

/** Petite fenêtre de saisie (nom de dossier…). */
export function PromptDialog({ title, label, initial = "", confirm, onClose, onSubmit }: {
  title: string; label: string; initial?: string; confirm: string; onClose: () => void; onSubmit: (v: string) => Promise<void> | void;
}) {
  const [value, setValue] = useState(initial);
  const [error, setError] = useState("");
  return (
    <Modal title={title} onClose={onClose}>
      <form className="stack" onSubmit={async (e) => {
        e.preventDefault();
        try {
          await onSubmit(value);
          onClose();
        } catch (err) {
          setError((err as Error).message);
        }
      }}>
        <label className="field"><span>{label}</span>
          <input className="input" value={value} onChange={(e) => setValue(e.target.value)} required />
        </label>
        {error && <p className="error">{error}</p>}
        <div className="row" style={{ justifyContent: "flex-end" }}>
          <button type="button" className="btn" onClick={onClose}>Annuler</button>
          <button className="btn primary">{confirm}</button>
        </div>
      </form>
    </Modal>
  );
}

export function ConfirmDialog({ title, message, confirm, danger, onClose, onConfirm }: {
  title: string; message: string; confirm: string; danger?: boolean; onClose: () => void; onConfirm: () => Promise<void> | void;
}) {
  return (
    <Modal title={title} onClose={onClose}>
      <p style={{ margin: 0 }}>{message}</p>
      <div className="row" style={{ justifyContent: "flex-end" }}>
        <button className="btn" onClick={onClose}>Annuler</button>
        <button className={`btn ${danger ? "primary" : "primary"}`} onClick={async () => { await onConfirm(); onClose(); }}>{confirm}</button>
      </div>
    </Modal>
  );
}
