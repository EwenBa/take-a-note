import { requireAuth } from "@/lib/auth";
import { handle } from "@/lib/http";
import { exportUserZip } from "@/lib/transfer";

/** Export de toutes ses notes en Markdown, dans un ZIP (pièces jointes incluses). */
export const GET = handle(async (req: Request) => {
  const { user } = requireAuth(req);
  const zip = exportUserZip(user.id);
  const date = new Date().toISOString().slice(0, 10);
  return new Response(new Uint8Array(zip), {
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": `attachment; filename="take-a-note-${user.username}-${date}.zip"`,
      "Cache-Control": "no-store",
    },
  });
});
