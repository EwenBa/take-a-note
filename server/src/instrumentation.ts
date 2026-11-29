/** Au démarrage du serveur : nettoyage de la corbeille et de l'historique (> 30 jours), puis toutes les heures. */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { purgeExpired } = await import("./lib/notes");
  const run = () => {
    try {
      const r = purgeExpired();
      if (r.notes || r.versions) console.log(`[take-a-note] nettoyage : ${r.notes} note(s), ${r.versions} version(s)`);
    } catch (err) {
      console.error("[take-a-note] nettoyage impossible", err);
    }
  };
  run();
  setInterval(run, 60 * 60_000).unref();
}
