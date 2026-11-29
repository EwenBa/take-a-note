import { listDevices } from "@/lib/admin";
import { requireAuth } from "@/lib/auth";
import { handle, json } from "@/lib/http";

export const GET = handle(async (req: Request) => json({ devices: listDevices(requireAuth(req).user.id) }));
