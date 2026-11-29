import { access, constants, mkdir } from "node:fs/promises";
import { getPaths, type Env } from "./config";
import pkg from "../../package.json";

export type HealthReport = {
  status: "ok" | "error";
  app: string;
  version: string;
  dataDir: string;
  dataWritable: boolean;
  time: string;
  error?: string;
};

/** Crée DATA_DIR et DATA_DIR/uploads s'ils n'existent pas. */
export async function ensureDataDirs(env: Env = process.env) {
  const paths = getPaths(env);
  await mkdir(paths.uploads, { recursive: true });
  return paths;
}

export function getVersion(env: Env = process.env): string {
  return env.APP_VERSION?.trim() || pkg.version;
}

/** Vérifie que le serveur peut écrire dans son dossier de données. */
export async function checkHealth(
  env: Env = process.env,
  now: Date = new Date(),
): Promise<HealthReport> {
  const { dataDir } = getPaths(env);
  const base = {
    app: "Take a NOTE",
    version: getVersion(env),
    dataDir,
    time: now.toISOString(),
  };
  try {
    await ensureDataDirs(env);
    await access(dataDir, constants.W_OK);
    return { ...base, status: "ok", dataWritable: true };
  } catch (err) {
    return {
      ...base,
      status: "error",
      dataWritable: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}
