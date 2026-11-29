import { requireAuth } from "@/lib/auth";
import { badRequest, handle, HttpError, json } from "@/lib/http";
import { importKeep, importMarkdown } from "@/lib/transfer";

const MAX_IMPORT_BYTES = 500 * 1024 * 1024;

/** Import (multipart : kind = keep | markdown, file). */
export const POST = handle(async (req: Request) => {
  const { user } = requireAuth(req);
  if (Number(req.headers.get("content-length") ?? 0) > MAX_IMPORT_BYTES) {
    throw new HttpError(413, "Archive trop grosse (500 Mo maximum)", "too_large");
  }
  const form = await req.formData().catch(() => {
    throw badRequest("Formulaire invalide");
  });
  const file = form.get("file");
  const kind = form.get("kind");
  if (!(file instanceof File)) throw badRequest("Aucun fichier reçu");
  const data = new Uint8Array(await file.arrayBuffer());
  try {
    const result = kind === "keep" ? importKeep(user.id, data) : importMarkdown(user.id, file.name, data);
    return json({ result });
  } catch (err) {
    if (err instanceof HttpError) throw err;
    throw badRequest("Archive illisible : vérifie que c'est bien un .zip ou un .md");
  }
});
