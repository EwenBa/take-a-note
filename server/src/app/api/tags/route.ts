import { requireAuth } from "@/lib/auth";
import { handle, json } from "@/lib/http";
import { listTags } from "@/lib/notes";

export const GET = handle(async (req: Request) => json({ tags: listTags(requireAuth(req).user.id) }));
