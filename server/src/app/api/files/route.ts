import { requireAuth } from "@/lib/auth";
import { MAX_UPLOAD_BYTES } from "@/lib/config";
import { saveUpload } from "@/lib/files";
import { badRequest, handle, HttpError, json } from "@/lib/http";

/** Envoi d'une image / pièce jointe (multipart : file, noteId). 25 Mo max, exécutables refusés. */
export const POST = handle(async (req: Request) => {
  const { user } = requireAuth(req);
  const length = Number(req.headers.get("content-length") ?? 0);
  if (length > MAX_UPLOAD_BYTES + 64 * 1024) throw new HttpError(413, "Fichier trop gros (25 Mo maximum)", "too_large");
  const form = await req.formData().catch(() => {
    throw badRequest("Formulaire invalide");
  });
  const file = form.get("file");
  if (!(file instanceof File)) throw badRequest("Aucun fichier reçu");
  const noteId = typeof form.get("noteId") === "string" ? (form.get("noteId") as string) : null;
  return json({ file: await saveUpload(user.id, file, noteId || null) }, { status: 201 });
});
