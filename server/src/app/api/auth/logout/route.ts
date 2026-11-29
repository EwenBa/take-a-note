import { clearSessionCookie, deleteSession, getAuth } from "@/lib/auth";
import { handle, json } from "@/lib/http";

export const POST = handle(async (req: Request) => {
  const auth = getAuth(req);
  if (auth) deleteSession(auth.sessionId);
  return json({ ok: true }, { headers: { "Set-Cookie": clearSessionCookie() } });
});
