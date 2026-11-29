import { existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import type { Env } from "./config";

/**
 * L'APK Android est embarqué dans l'image Docker (APK_DIR, /app/apk par défaut en prod) :
 *   APK_DIR/take-a-note.apk
 *   APK_DIR/version.json   → { "versionCode": 12, "versionName": "0.1.0" }
 */
export type ApkInfo = {
  available: boolean;
  versionCode: number;
  versionName: string;
  size: number;
  file: string;
};

export function getApkDir(env: Env = process.env): string {
  return path.resolve(env.APK_DIR?.trim() || "./apk");
}

export function getApkInfo(env: Env = process.env): ApkInfo {
  const dir = getApkDir(env);
  const file = path.join(dir, "take-a-note.apk");
  let versionCode = 0;
  let versionName = "aucune";
  try {
    const meta = JSON.parse(readFileSync(path.join(dir, "version.json"), "utf8"));
    versionCode = Number(meta.versionCode) || 0;
    versionName = String(meta.versionName ?? versionCode);
  } catch {
    /* pas d'APK embarqué (dev) */
  }
  const available = existsSync(file);
  return { available, versionCode, versionName, size: available ? statSync(file).size : 0, file };
}

/**
 * Mise à jour obligatoire : une appli plus ancienne que l'APK servi par le serveur est refusée.
 * Renvoie true si la version de l'appli (en-tête X-App-Version) est trop ancienne.
 */
export function isAppOutdated(appVersion: number | null, env: Env = process.env): boolean {
  if (appVersion === null) return false;
  const apk = getApkInfo(env);
  return apk.available && apk.versionCode > 0 && appVersion < apk.versionCode;
}
