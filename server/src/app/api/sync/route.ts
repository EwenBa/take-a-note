import { getApkInfo } from "@/lib/apk";
import { requireAuth } from "@/lib/auth";
import { listFolders } from "@/lib/folders";
import { handle, json } from "@/lib/http";
import { listNotes, listTags } from "@/lib/notes";
import { listReminders } from "@/lib/reminders";

/**
 * Synchro de l'appli Android : tout ce que l'utilisateur voit, en un appel.
 * (Volume familial : on renvoie l'état complet, l'appli remplace son cache.)
 */
export const GET = handle(async (req: Request) => {
  const { user } = requireAuth(req);
  const apk = getApkInfo();
  return json({
    serverTime: new Date().toISOString(),
    user: { id: user.id, username: user.username, displayName: user.display_name, theme: user.theme },
    app: { versionCode: apk.versionCode, versionName: apk.versionName, available: apk.available },
    notes: listNotes(user.id),
    folders: listFolders(user.id),
    tags: listTags(user.id),
    reminders: listReminders(user.id),
  });
});
