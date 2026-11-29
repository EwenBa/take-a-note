import { countUsers, getAuth } from "@/lib/auth";
import { handle, json } from "@/lib/http";

/** État de connexion : faut-il créer le compte admin ? qui est connecté ? */
export const GET = handle(async (req: Request) => {
  const auth = getAuth(req);
  return json({ setupNeeded: countUsers() === 0, user: auth?.user ?? null });
});
