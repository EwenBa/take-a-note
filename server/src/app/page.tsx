import { Logo, Wordmark } from "@/components/Logo";

/** Page d'accueil provisoire (jalon 0). La connexion arrive au jalon 1. */
export default function Home() {
  return (
    <main
      style={{
        minHeight: "100vh",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: 24,
      }}
    >
      <section
        style={{
          background: "var(--surface)",
          border: "1px solid var(--border)",
          borderRadius: 20,
          padding: "40px 36px",
          maxWidth: 440,
          width: "100%",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          gap: 16,
          textAlign: "center",
        }}
      >
        <Logo size={96} />
        <h1 style={{ margin: 0, fontSize: 36 }}>
          <Wordmark />
        </h1>
        <p style={{ margin: 0, color: "var(--muted)", lineHeight: 1.5 }}>
          Le serveur tourne. La création du compte administrateur et la connexion arrivent au
          prochain jalon.
        </p>
        <a href="/api/health" style={{ fontSize: 14 }}>
          État du serveur
        </a>
      </section>
    </main>
  );
}
