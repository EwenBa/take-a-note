import { connection } from "next/server";

/** Erreur métier renvoyée telle quelle au client (message en français). */
export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
    public code?: string,
  ) {
    super(message);
  }
}

export const badRequest = (msg: string) => new HttpError(400, msg);
export const unauthorized = (msg = "Connexion requise") => new HttpError(401, msg, "unauthorized");
export const forbidden = (msg = "Accès refusé") => new HttpError(403, msg, "forbidden");
export const notFound = (msg = "Introuvable") => new HttpError(404, msg, "not_found");

export function json(data: unknown, init?: ResponseInit) {
  return Response.json(data, {
    ...init,
    headers: { "Cache-Control": "no-store", ...(init?.headers ?? {}) },
  });
}

/**
 * Enveloppe un handler : route toujours dynamique (jamais prérendue au build),
 * et les HttpError deviennent des réponses JSON propres.
 */
export function handle<A extends unknown[]>(fn: (...args: A) => Promise<Response>) {
  return async (...args: A): Promise<Response> => {
    await connection();
    try {
      return await fn(...args);
    } catch (err) {
      if (err instanceof HttpError) {
        return json({ error: err.message, code: err.code }, { status: err.status });
      }
      console.error("[take-a-note]", err);
      return json({ error: "Erreur interne du serveur" }, { status: 500 });
    }
  };
}

export async function readJson<T = Record<string, unknown>>(req: Request): Promise<T> {
  try {
    return (await req.json()) as T;
  } catch {
    throw badRequest("Corps JSON invalide");
  }
}

export function str(value: unknown, field: string, { max = 10_000, optional = false } = {}): string {
  if (value === undefined || value === null) {
    if (optional) return "";
    throw badRequest(`Champ manquant : ${field}`);
  }
  if (typeof value !== "string") throw badRequest(`Champ invalide : ${field}`);
  if (value.length > max) throw badRequest(`Champ trop long : ${field}`);
  return value;
}
