"use client";

import { useCallback, useEffect, useState } from "react";
import { api, formatBytes, formatDate } from "./api";
import { ConfirmDialog, PromptDialog } from "./dialogs";
import { Icon } from "./icons";
import { Modal, useToast } from "./ui";

type AdminUser = {
  id: string; username: string; displayName: string; isAdmin: boolean; disabled: boolean; totpEnabled: boolean;
  createdAt: string; notes: number; bytes: number; lastSeen: string | null; protected: boolean;
};
type Stats = {
  serverVersion: string;
  apk: { available: boolean; versionCode: number; versionName: string };
  outdatedDevices: number;
  disk: { database: number; uploads: number; total: number };
  counts: { users: number; notes: number };
};
type Device = { id: string; userName: string; deviceName: string | null; appVersion: number | null; lastSeen: string };

export function AdminPage() {
  const toast = useToast();
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [stats, setStats] = useState<Stats | null>(null);
  const [devices, setDevices] = useState<Device[]>([]);
  const [creating, setCreating] = useState(false);
  const [resetFor, setResetFor] = useState<AdminUser | null>(null);
  const [revokeFor, setRevokeFor] = useState<Device | null>(null);

  const load = useCallback(async () => {
    const [u, s] = await Promise.all([
      api<{ users: AdminUser[] }>("/api/admin/users"),
      api<{ stats: Stats; devices: Device[] }>("/api/admin/stats"),
    ]);
    setUsers(u.users);
    setStats(s.stats);
    setDevices(s.devices);
  }, []);

  useEffect(() => {
    const t = setTimeout(() => load().catch((e) => toast(e.message)), 0);
    return () => clearTimeout(t);
  }, [load, toast]);

  async function toggle(u: AdminUser) {
    const d = await api<{ users: AdminUser[] }>(`/api/admin/users/${u.id}`, { method: "PATCH", body: { disabled: !u.disabled } });
    setUsers(d.users);
    toast(u.disabled ? `${u.displayName} réactivé : tout revient` : `${u.displayName} désactivé`);
  }

  return (
    <div className="page">
      {stats && (
        <section className="card">
          <h3>Serveur</h3>
          <div className="stats">
            <div className="stat"><span className="muted small-text">Espace disque</span><b>{formatBytes(stats.disk.total)}</b><span className="small-text muted">BDD {formatBytes(stats.disk.database)} · fichiers {formatBytes(stats.disk.uploads)}</span></div>
            <div className="stat"><span className="muted small-text">Comptes · notes</span><b>{stats.counts.users} · {stats.counts.notes}</b></div>
            <div className="stat"><span className="muted small-text">Version serveur</span><b style={{ fontSize: 15, wordBreak: "break-all" }}>{stats.serverVersion.slice(0, 12)}</b></div>
            <div className="stat"><span className="muted small-text">APK servi</span><b>{stats.apk.available ? stats.apk.versionName : "aucun"}</b>
              {stats.outdatedDevices > 0 && <span className="badge accent">{stats.outdatedDevices} téléphone(s) à mettre à jour</span>}
            </div>
          </div>
        </section>
      )}

      <section className="card">
        <div className="row"><h3 style={{ flex: 1 }}><Icon name="users" size={18} /> Comptes</h3>
          <button className="btn primary" onClick={() => setCreating(true)}><Icon name="plus" /> Créer un compte</button></div>
        <div className="table-wrap">
          <table>
            <thead><tr><th>Compte</th><th>Notes</th><th>Fichiers</th><th>Dernière activité</th><th>État</th><th /></tr></thead>
            <tbody>
              {users.map((u) => (
                <tr key={u.id}>
                  <td><b>{u.displayName}</b><br /><span className="muted small-text">{u.username}{u.isAdmin ? " · admin" : ""}{u.totpEnabled ? " · 2FA" : ""}</span></td>
                  <td>{u.notes}</td>
                  <td>{formatBytes(u.bytes)}</td>
                  <td className="small-text">{u.lastSeen ? formatDate(u.lastSeen) : "—"}</td>
                  <td>{u.disabled ? <span className="badge">Désactivé</span> : <span className="badge accent">Actif</span>}</td>
                  <td>
                    <div className="row" style={{ justifyContent: "flex-end", flexWrap: "nowrap" }}>
                      <button className="btn small" onClick={() => setResetFor(u)}>Mot de passe</button>
                      {!u.protected && <button className="btn small" onClick={() => toggle(u)}>{u.disabled ? "Réactiver" : "Désactiver"}</button>}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="card">
        <h3><Icon name="phone" size={18} /> Appareils connectés</h3>
        {devices.length === 0 ? <p className="muted" style={{ margin: 0 }}>Aucun téléphone connecté.</p> : (
          <div className="list">
            {devices.map((d) => (
              <div className="list-item" key={d.id}>
                <span className="grow"><b>{d.deviceName ?? "Android"}</b> · {d.userName} <span className="muted small-text">· appli v{d.appVersion ?? "?"} · vu {formatDate(d.lastSeen)}</span></span>
                <button className="btn small danger" onClick={() => setRevokeFor(d)}>Révoquer</button>
              </div>
            ))}
          </div>
        )}
      </section>

      {creating && <CreateUserDialog onClose={() => setCreating(false)} onDone={(list) => { setUsers(list); toast("Compte créé"); }} />}
      {resetFor && (
        <PromptDialog
          title={`Nouveau mot de passe pour ${resetFor.displayName}`}
          label="Mot de passe (8 caractères min.) — ses appareils seront déconnectés"
          confirm="Réinitialiser"
          onClose={() => setResetFor(null)}
          onSubmit={async (password) => {
            await api(`/api/admin/users/${resetFor.id}`, { method: "PATCH", body: { password } });
            toast("Mot de passe réinitialisé");
          }}
        />
      )}
      {revokeFor && (
        <ConfirmDialog
          title="Révoquer ce téléphone ?"
          message={`${revokeFor.deviceName ?? "Ce téléphone"} (${revokeFor.userName}) sera déconnecté et devra se reconnecter.`}
          confirm="Révoquer"
          danger
          onClose={() => setRevokeFor(null)}
          onConfirm={async () => { await api(`/api/admin/devices/${revokeFor.id}`, { method: "DELETE" }); await load(); }}
        />
      )}
    </div>
  );
}

function CreateUserDialog({ onClose, onDone }: { onClose: () => void; onDone: (u: AdminUser[]) => void }) {
  const [username, setUsername] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  return (
    <Modal title="Créer un compte" onClose={onClose}>
      <form className="stack" onSubmit={async (e) => {
        e.preventDefault();
        setError("");
        try {
          const d = await api<{ users: AdminUser[] }>("/api/admin/users", { body: { username, displayName, password } });
          onDone(d.users);
          onClose();
        } catch (err) {
          setError((err as Error).message);
        }
      }}>
        <label className="field"><span>Identifiant</span><input className="input" value={username} onChange={(e) => setUsername(e.target.value)} required /></label>
        <label className="field"><span>Nom affiché</span><input className="input" value={displayName} onChange={(e) => setDisplayName(e.target.value)} placeholder="Maman" /></label>
        <label className="field"><span>Mot de passe provisoire (8 caractères min.)</span><input className="input" type="text" value={password} onChange={(e) => setPassword(e.target.value)} required minLength={8} /></label>
        {error && <p className="error">{error}</p>}
        <div className="row" style={{ justifyContent: "flex-end" }}>
          <button type="button" className="btn" onClick={onClose}>Annuler</button>
          <button className="btn primary">Créer</button>
        </div>
      </form>
    </Modal>
  );
}
