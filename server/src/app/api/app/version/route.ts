import { connection } from "next/server";
import { getApkInfo } from "@/lib/apk";
import { handle, json } from "@/lib/http";

/** Version de l'APK servie par ce serveur (l'appli compare avec la sienne : MAJ obligatoire si plus ancienne). */
export const GET = handle(async () => {
  await connection();
  const apk = getApkInfo();
  return json({ versionCode: apk.versionCode, versionName: apk.versionName, available: apk.available, size: apk.size });
});
