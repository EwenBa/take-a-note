"use client";

import { use, useEffect, useState } from "react";
import { api, formatDate, type Note } from "./api";
import { Icon } from "./icons";
import { Wordmark } from "./ui";

export default function PrintView({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [note, setNote] = useState<Note | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    api<{ note: Note }>(`/api/notes/${id}`)
      .then((d) => {
        setNote(d.note);
        document.title = d.note.title || "Note";
        // Laisse le temps aux images de se charger avant d'ouvrir l'impression.
        setTimeout(() => window.print(), 600);
      })
      .catch((e) => setError(e.message));
  }, [id]);

  if (error) return <main className="print-page"><p className="error">{error}</p></main>;
  if (!note) return <main className="print-page"><p>Chargement…</p></main>;

  return (
    <main className="print-page">
      <div className="no-print row" style={{ marginBottom: 20 }}>
        <button className="btn primary" onClick={() => window.print()}><Icon name="print" /> Imprimer / Enregistrer en PDF</button>
        <span className="muted small-text">Choisis « Enregistrer au format PDF » comme imprimante.</span>
      </div>
      <h1 style={{ fontFamily: "var(--font-brand)", margin: "0 0 4px" }}>{note.title || "Sans titre"}</h1>
      <p style={{ margin: "0 0 20px", color: "#5c5d63", fontSize: 13 }}>
        <Wordmark /> · {note.ownerName} · modifiée le {formatDate(note.updatedAt)}
        {note.tags.length > 0 && ` · ${note.tags.map((t) => `#${t}`).join(" ")}`}
      </p>
      <div className="prose" dangerouslySetInnerHTML={{ __html: note.html }} />
    </main>
  );
}
