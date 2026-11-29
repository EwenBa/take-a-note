"use client";

import { useState, type FormEvent } from "react";
import { api, ApiError, type User } from "./api";
import { Logo, Wordmark } from "./ui";

/** Premier lancement : création du compte administrateur. */
export function SetupScreen({ onDone }: { onDone: (u: User) => void }) {
  const [username, setUsername] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError("");
    if (password !== confirm) return setError("Les deux mots de passe ne correspondent pas");
    setBusy(true);
    try {
      const { user } = await api<{ user: User }>("/api/auth/setup", { body: { username, displayName, password } });
      onDone(user);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erreur");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="auth-page">
      <form className="auth-card stack" onSubmit={submit}>
        <div className="auth-head">
          <Logo size={72} />
          <h1><Wordmark /></h1>
          <p className="muted" style={{ margin: 0 }}>
            Bienvenue ! Crée le compte <b>administrateur</b>. C&apos;est lui qui créera ensuite les comptes de tes proches.
          </p>
        </div>
        <label className="field"><span>Identifiant</span>
          <input className="input" value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" required />
        </label>
        <label className="field"><span>Nom affiché</span>
          <input className="input" value={displayName} onChange={(e) => setDisplayName(e.target.value)} placeholder="Ewen" />
        </label>
        <label className="field"><span>Mot de passe (8 caractères minimum)</span>
          <input className="input" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" required minLength={8} />
        </label>
        <label className="field"><span>Confirmation</span>
          <input className="input" type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="new-password" required />
        </label>
        {error && <p className="error" role="alert">{error}</p>}
        <button className="btn primary" disabled={busy}>Créer le compte administrateur</button>
      </form>
    </main>
  );
}

export function LoginScreen({ onDone }: { onDone: (u: User) => void }) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [totp, setTotp] = useState("");
  const [needTotp, setNeedTotp] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      const { user } = await api<{ user: User }>("/api/auth/login", { body: { username, password, totp: totp || undefined } });
      onDone(user);
    } catch (err) {
      if (err instanceof ApiError && err.code === "totp_required") {
        setNeedTotp(true);
      } else {
        setError(err instanceof Error ? err.message : "Erreur");
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="auth-page">
      <form className="auth-card stack" onSubmit={submit}>
        <div className="auth-head">
          <Logo size={72} />
          <h1><Wordmark /></h1>
        </div>
        <label className="field"><span>Identifiant</span>
          <input className="input" value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" required />
        </label>
        <label className="field"><span>Mot de passe</span>
          <input className="input" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required />
        </label>
        {needTotp && (
          <label className="field"><span>Code de double authentification</span>
            <input className="input" inputMode="numeric" autoComplete="one-time-code" value={totp} onChange={(e) => setTotp(e.target.value)} placeholder="123 456" autoFocus required />
          </label>
        )}
        {error && <p className="error" role="alert">{error}</p>}
        <button className="btn primary" disabled={busy}>Se connecter</button>
        <p className="muted small-text" style={{ margin: 0, textAlign: "center" }}>Pas de compte ? Demande à l&apos;administrateur.</p>
      </form>
    </main>
  );
}
