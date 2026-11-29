import { requireAuth } from "@/lib/auth";
import { handle, json } from "@/lib/http";
import { emptyTrash } from "@/lib/notes";

/** Vide la corbeille (définitif). */
export const DELETE = handle(async (req: Request) => {
  emptyTrash(requireAuth(req).user.id);
  return json({ ok: true });
});
