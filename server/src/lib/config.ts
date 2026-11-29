import path from "node:path";

/** Variables d'environnement lues par le serveur (sous-ensemble de process.env). */
export type Env = Record<string, string | undefined>;

/**
 * Toutes les données de Take a NOTE vivent dans un seul dossier (DATA_DIR) :
 *   DATA_DIR/notes.db   → base SQLite
 *   DATA_DIR/uploads/   → images et pièces jointes
 * En Docker, DATA_DIR vaut /data (volume monté). En dev, ./data.
 */
export function getDataDir(env: Env = process.env): string {
  const raw = env.DATA_DIR?.trim();
  return path.resolve(raw && raw.length > 0 ? raw : "./data");
}

export function getPaths(env: Env = process.env) {
  const dataDir = getDataDir(env);
  return {
    dataDir,
    database: path.join(dataDir, "notes.db"),
    uploads: path.join(dataDir, "uploads"),
  };
}

/** Limite des pièces jointes validée dans le cahier des charges : 25 Mo. */
export const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;

export const APP_NAME = "Take a NOTE";
