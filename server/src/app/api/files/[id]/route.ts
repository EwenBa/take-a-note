import { readFile } from "node:fs/promises";
import { requireAuth } from "@/lib/auth";
import { deleteFile, getFileForUser } from "@/lib/files";
import { handle, json } from "@/lib/http";

type Ctx = { params: Promise<{ id: string }> };

const INLINE = /^(image\/(png|jpe?g|gif|webp|avif)|application\/pdf|audio\/|video\/)/;

export const GET = handle(async (req: Request, ctx: Ctx) => {
  const { user } = requireAuth(req);
  const f = getFileForUser(user.id, (await ctx.params).id);
  const data = await readFile(f.path);
  const disposition = INLINE.test(f.mime) ? "inline" : "attachment";
  return new Response(new Uint8Array(data), {
    headers: {
      "Content-Type": f.mime,
      "Content-Length": String(data.byteLength),
      "Content-Disposition": `${disposition}; filename*=UTF-8''${encodeURIComponent(f.name)}`,
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; img-src 'self'; media-src 'self'; style-src 'unsafe-inline'",
      "Cache-Control": "private, max-age=86400",
    },
  });
});

export const DELETE = handle(async (req: Request, ctx: Ctx) => {
  deleteFile(requireAuth(req).user.id, (await ctx.params).id);
  return json({ ok: true });
});
