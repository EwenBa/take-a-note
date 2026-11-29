import { readFile } from "node:fs/promises";
import { getApkInfo } from "@/lib/apk";
import { getAuth } from "@/lib/auth";
import { handle, notFound, unauthorized } from "@/lib/http";

/** Téléchargement de l'APK embarqué dans l'image (compte requis, cookie ou jeton d'appareil). */
export const GET = handle(async (req: Request) => {
  // Pas de contrôle de version ici : une appli trop ancienne doit pouvoir télécharger sa mise à jour.
  if (!getAuth(req)) throw unauthorized();
  const apk = getApkInfo();
  if (!apk.available) throw notFound("Aucun APK sur ce serveur (il est ajouté par la CI dans l'image Docker)");
  const data = await readFile(apk.file);
  return new Response(new Uint8Array(data), {
    headers: {
      "Content-Type": "application/vnd.android.package-archive",
      "Content-Length": String(data.byteLength),
      "Content-Disposition": `attachment; filename="take-a-note-${apk.versionName}.apk"`,
      "Cache-Control": "no-store",
    },
  });
});
