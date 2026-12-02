"use client";

import { useEffect, useState } from "react";
import { api, formatDate, type User } from "./api";
import { Icon } from "./icons";
import { useToast } from "./ui";

type Device = { id: string; deviceName: string | null; appVersion: number | null; lastSeen: string; createdAt: string };

export function SettingsPage({ user, onUser }: { user: User; onUser: (u: User) => void }) {
  const toast = useToast();
  const [displayName, setDisplayName] = useState(user.display_name);
  const [mapLimit, setMapLimit] = useState(String(user.map_limit ?? 500));
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [pwMsg, setPwMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [devices, setDevices] = useState<Device[]>([]);
  const [totp, setTotp] = useState<{ qr: string; secret: string } | null>(null);
  const [code, setCode] = useState("");
  const [disablePw, setDisablePw] = useState("");
  const [totpMsg, setTotpMsg] = useState("");
  const [importKind, setImportKind] = useState<"keep" | "markdown">("keep");
  const [importMsg, setImportMsg] = useState("");
  const [importing, setImporting] = useState(false);
  const [apk, setApk] = useState<{ available: boolean; versionName: string } | null>(null);

  useEffect(() => {
    api<{ devices: Device[] }>("/api/me/devices").then((d) => setDevices(d.devices));
    api<{ available: boolean; versionName: string }>("/api/app/version").then(setApk);
  }, []);

  async function saveProfile(body: Record<string, unknown>) {
    const { user: u } = await api<{ user: User }>("/api/me", { method: "PATCH", body });
    onUser(u);
    toast("Enregistré");
  }

  async function changePassword() {
    setPwMsg(null);
    try {
      await api("/api/me", { method: "PATCH", body: { currentPassword: current, newPassword: next } });
      setCurrent("");
      setNext("");
      setPwMsg({ ok: true, text: "Mot de passe changé. Les autres appareils sont déconnectés." });
    } catch (e) {
      setPwMsg({ ok: false, text: (e as Error).message });
    }
  }

  async function startTotp() {
    setTotpMsg("");
    setTotp(await api<{ qr: string; secret: string }>("/api/auth/totp"));
  }

  async function enableTotp() {
    try {
      await api("/api/auth/totp", { body: { code } });
      setTotp(null);
      setCode("");
      onUser({ ...user, totp_enabled: 1 });
      toast("Double authentification activée");
    } catch (e) {
      setTotpMsg((e as Error).message);
    }
  }

  async function disableTotp() {
    try {
      await api("/api/auth/totp", { method: "DELETE", body: { password: disablePw } });
      setDisablePw("");
      onUser({ ...user, totp_enabled: 0 });
      toast("Double authentification désactivée");
    } catch (e) {
      setTotpMsg((e as Error).message);
    }
  }

  async function revoke(id: string) {
    await api(`/api/me/devices/${id}`, { method: "DELETE" });
    setDevices((d) => d.filter((x) => x.id !== id));
  }

  async function runImport(file: File) {
    setImportMsg("");
    setImporting(true);
    const form = new FormData();
    form.append("kind", importKind);
    form.append("file", file);
    try {
      const { result } = await api<{ result: { notes: number; files: number; skipped: number } }>("/api/import", { form });
      setImportMsg(`${result.notes} note(s) importée(s), ${result.files} pièce(s) jointe(s)${result.skipped ? `, ${result.skipped} ignorée(s)` : ""}. Elles sont dans le dossier « Import ${importKind === "keep" ? "Google Keep" : "Markdown"} ».`);
      window.dispatchEvent(new Event("tan:refresh"));
    } catch (e) {
      setImportMsg((e as Error).message);
    } finally {
      setImporting(false);
    }
  }

  return (
    <div className="page">
      <section className="card">
        <h3>Profil</h3>
        <div className="row">
          <label className="field" style={{ flex: 1, minWidth: 200 }}><span>Nom affiché</span>
            <input className="input" value={displayName} onChange={(e) => setDisplayName(e.target.value)} />
          </label>
          <button className="btn" style={{ alignSelf: "flex-end" }} onClick={() => saveProfile({ displayName })}>Enregistrer</button>
        </div>
        <div className="field"><span>Thème</span>
          <div className="row" role="radiogroup" aria-label="Thème">
            {([["auto", "Automatique"], ["light", "Clair"], ["dark", "Sombre"]] as const).map(([k, label]) => (
              <button key={k} role="radio" aria-checked={user.theme === k} className={`btn${user.theme === k ? " active" : ""}`} onClick={() => saveProfile({ theme: k })}>{label}</button>
            ))}
          </div>
        </div>
        <div className="row">
          <label className="field" style={{ flex: 1, minWidth: 200 }}><span>Carte : notes affichées au maximum (10 à 5000)</span>
            <input className="input" type="number" min={10} max={5000} step={10} value={mapLimit} onChange={(e) => setMapLimit(e.target.value)} />
          </label>
          <button className="btn" style={{ alignSelf: "flex-end" }} disabled={Number(mapLimit) === user.map_limit}
            onClick={() => saveProfile({ mapLimit: Number(mapLimit) }).catch((e) => toast((e as Error).message))}>Enregistrer</button>
        </div>
      </section>

      <section className="card">
        <h3>Mot de passe</h3>
        <div className="row">
          <label className="field" style={{ flex: 1, minWidth: 180 }}><span>Actuel</span>
            <input className="input" type="password" value={current} onChange={(e) => setCurrent(e.target.value)} autoComplete="current-password" />
          </label>
          <label className="field" style={{ flex: 1, minWidth: 180 }}><span>Nouveau (8 caractères min.)</span>
            <input className="input" type="password" value={next} onChange={(e) => setNext(e.target.value)} autoComplete="new-password" />
          </label>
          <button className="btn" style={{ alignSelf: "flex-end" }} onClick={changePassword} disabled={!current || !next}>Changer</button>
        </div>
        {pwMsg && <p className={pwMsg.ok ? "success" : "error"}>{pwMsg.text}</p>}
      </section>

      <section className="card">
        <h3><Icon name="shield" size={18} /> Double authentification</h3>
        {user.totp_enabled ? (
          <>
            <p className="success">Activée : un code de ton appli d&apos;authentification est demandé à chaque connexion.</p>
            <div className="row">
              <input className="input" type="password" placeholder="Mot de passe pour désactiver" style={{ flex: 1, minWidth: 200 }} value={disablePw} onChange={(e) => setDisablePw(e.target.value)} aria-label="Mot de passe" />
              <button className="btn danger" onClick={disableTotp} disabled={!disablePw}>Désactiver</button>
            </div>
          </>
        ) : totp ? (
          <div className="stack">
            <p className="muted" style={{ margin: 0 }}>Scanne ce QR code avec ton appli (Aegis, Google Authenticator…), puis saisis le code affiché.</p>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img className="qr" src={totp.qr} alt="QR code de double authentification" width={220} height={220} />
            <p className="small-text muted" style={{ margin: 0 }}>Clé manuelle : <code>{totp.secret}</code></p>
            <div className="row">
              <input className="input" inputMode="numeric" placeholder="123 456" style={{ width: 160 }} value={code} onChange={(e) => setCode(e.target.value)} aria-label="Code" />
              <button className="btn primary" onClick={enableTotp} disabled={!code}>Activer</button>
            </div>
          </div>
        ) : (
          <div className="row"><p className="muted" style={{ margin: 0, flex: 1 }}>Facultative. Ajoute un code à 6 chiffres en plus du mot de passe.</p>
            <button className="btn" onClick={startTotp}>Configurer</button></div>
        )}
        {totpMsg && <p className="error">{totpMsg}</p>}
      </section>

      <section className="card">
        <h3><Icon name="phone" size={18} /> Appli Android</h3>
        {apk?.available ? (
          <div className="row">
            <p className="muted" style={{ margin: 0, flex: 1 }}>Version {apk.versionName}. Ouvre ce lien sur ton téléphone pour l&apos;installer (autorise les sources inconnues pour ton navigateur).</p>
            <a className="btn primary" href="/api/app/apk"><Icon name="download" /> Télécharger l&apos;APK</a>
          </div>
        ) : (
          <p className="muted" style={{ margin: 0 }}>Aucun APK sur ce serveur pour l&apos;instant (il est ajouté automatiquement dans l&apos;image Docker publiée par la CI).</p>
        )}
        <b className="small-text">Mes appareils connectés</b>
        {devices.length === 0 ? <p className="muted small-text" style={{ margin: 0 }}>Aucun téléphone connecté.</p> : (
          <div className="list">
            {devices.map((d) => (
              <div className="list-item" key={d.id}>
                <span className="grow"><b>{d.deviceName ?? "Android"}</b> <span className="muted small-text">· appli v{d.appVersion ?? "?"} · vu {formatDate(d.lastSeen)}</span></span>
                <button className="btn small danger" onClick={() => revoke(d.id)}>Déconnecter</button>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="card">
        <h3>Importer / exporter</h3>
        <div className="row">
          <select className="input" style={{ width: "auto" }} value={importKind} onChange={(e) => setImportKind(e.target.value as "keep" | "markdown")} aria-label="Type d'import">
            <option value="keep">Google Keep (archive Takeout .zip)</option>
            <option value="markdown">Markdown (.md ou .zip, dossier Obsidian)</option>
          </select>
          <label className="btn">
            <Icon name="upload" /> {importing ? "Import en cours…" : "Choisir le fichier"}
            <input type="file" hidden accept={importKind === "keep" ? ".zip" : ".md,.markdown,.txt,.zip"} disabled={importing}
              onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) runImport(f); }} />
          </label>
        </div>
        {importMsg && <p className="small-text" style={{ margin: 0 }}>{importMsg}</p>}
        <div className="row">
          <p className="muted" style={{ margin: 0, flex: 1 }}>Toutes tes notes en Markdown, rangées par dossier, avec les pièces jointes. Pour une seule note en PDF : bouton imprimante dans la note.</p>
          <a className="btn" href="/api/export"><Icon name="download" /> Exporter (ZIP)</a>
        </div>
      </section>
    </div>
  );
}
