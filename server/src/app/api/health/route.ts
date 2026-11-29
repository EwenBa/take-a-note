import { connection } from "next/server";
import { checkHealth } from "@/lib/health";

/**
 * GET /api/health — utilisé par le HEALTHCHECK Docker et, plus tard,
 * par l'appli Android pour connaître la version du serveur.
 */
export async function GET() {
  // Rend la route dynamique : sans ça, Cache Components la prérendrait au build.
  await connection();
  const report = await checkHealth();
  return Response.json(report, {
    status: report.status === "ok" ? 200 : 503,
    headers: { "Cache-Control": "no-store" },
  });
}
