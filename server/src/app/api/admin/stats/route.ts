import { adminStats, listDevices } from "@/lib/admin";
import { requireAdmin } from "@/lib/auth";
import { handle, json } from "@/lib/http";

/** Espace disque, versions serveur/APK, appareils connectés. */
export const GET = handle(async (req: Request) => {
  requireAdmin(req);
  return json({ stats: adminStats(), devices: listDevices() });
});
