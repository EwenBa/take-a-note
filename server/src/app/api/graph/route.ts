import { requireAuth } from "@/lib/auth";
import { buildGraph } from "@/lib/graph";
import { handle, json } from "@/lib/http";

/** GET /api/graph : carte des liens des notes visibles (limite = réglage de l'utilisateur). */
export const GET = handle(async (req: Request) => {
  const { user } = requireAuth(req);
  return json(buildGraph(user.id, user.map_limit ?? 500));
});
