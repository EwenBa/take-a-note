import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  createSession, createUser, getAuth, isProtectedAdmin, login, requireAuth,
  resetRateLimitForTests, setupFirstAdmin,
} from "./auth";
import { openDatabase, setDbForTests, getDb } from "./db";
import { checkUpload, deleteFile, listNoteFiles, saveUpload } from "./files";
import { createFolder, deleteFolder, listFolders } from "./folders";
import {
  createNote, ftsQuery, listNotes, listVersions, purgeExpired, restoreNote, restoreVersion, trashNote, updateNote,
} from "./notes";
import { createReminder, listReminders, nextOccurrence, updateReminder } from "./reminders";
import { htmlToText, sanitizeNoteHtml } from "./sanitize";
import { addShare } from "./shares";
import { generateTotpSecret, totpCode, verifyTotp } from "./totp";

let dataDir: string;

beforeEach(() => {
  dataDir = mkdtempSync(path.join(tmpdir(), "tan-"));
  process.env.DATA_DIR = dataDir;
  process.env.APK_DIR = path.join(dataDir, "apk");
  setDbForTests(openDatabase(":memory:"));
  resetRateLimitForTests();
});

afterEach(() => {
  setDbForTests(undefined);
  rmSync(dataDir, { recursive: true, force: true });
});

async function family() {
  const admin = await setupFirstAdmin({ username: "ewen", password: "motdepasse1" });
  const maman = await createUser({ username: "maman", password: "motdepasse2" });
  const frere = await createUser({ username: "frere", password: "motdepasse3" });
  return { admin, maman, frere };
}

describe("comptes", () => {
  it("le premier compte devient admin, une seule fois", async () => {
    const { admin } = await family();
    expect(admin.is_admin).toBe(1);
    expect(isProtectedAdmin(admin.id)).toBe(true);
    await expect(setupFirstAdmin({ username: "autre", password: "motdepasse9" })).rejects.toThrow(/existe déjà/);
  });

  it("connexion par mot de passe, mauvais mot de passe refusé", async () => {
    await family();
    expect((await login({ username: "ewen", password: "motdepasse1" })).username).toBe("ewen");
    await expect(login({ username: "ewen", password: "faux" })).rejects.toThrow(/incorrect/);
  });

  it("bloque après trop d'essais", async () => {
    await family();
    for (let i = 0; i < 8; i++) await login({ username: "ewen", password: "x" }).catch(() => {});
    await expect(login({ username: "ewen", password: "motdepasse1" })).rejects.toThrow(/Trop de tentatives/);
  });

  it("2FA TOTP exigée quand activée", async () => {
    const { admin } = await family();
    const secret = generateTotpSecret();
    getDb().prepare("UPDATE users SET totp_secret = ?, totp_enabled = 1 WHERE id = ?").run(secret, admin.id);
    await expect(login({ username: "ewen", password: "motdepasse1" })).rejects.toThrow(/requis/);
    const user = await login({ username: "ewen", password: "motdepasse1", totp: totpCode(secret) });
    expect(user.id).toBe(admin.id);
  });

  it("jeton d'appareil + compte désactivé = plus d'accès", async () => {
    const { maman } = await family();
    const token = createSession(maman.id, "device", { deviceName: "Galaxy" });
    const req = new Request("http://x/api", { headers: { authorization: `Bearer ${token}` } });
    expect(getAuth(req)?.user.id).toBe(maman.id);
    getDb().prepare("UPDATE users SET disabled = 1 WHERE id = ?").run(maman.id);
    expect(getAuth(req)).toBeNull();
  });

  it("appli Android trop ancienne : MAJ obligatoire (426)", async () => {
    const { maman } = await family();
    const { mkdirSync, writeFileSync } = await import("node:fs");
    mkdirSync(process.env.APK_DIR!, { recursive: true });
    writeFileSync(path.join(process.env.APK_DIR!, "take-a-note.apk"), "apk");
    writeFileSync(path.join(process.env.APK_DIR!, "version.json"), JSON.stringify({ versionCode: 5, versionName: "0.5" }));
    const token = createSession(maman.id, "device");
    const old = new Request("http://x", { headers: { authorization: `Bearer ${token}`, "x-app-version": "4" } });
    expect(() => requireAuth(old)).toThrow(/Mise à jour/);
    const ok = new Request("http://x", { headers: { authorization: `Bearer ${token}`, "x-app-version": "5" } });
    expect(requireAuth(ok).user.id).toBe(maman.id);
  });
});

describe("TOTP", () => {
  it("vecteur RFC 6238 (59 s)", () => {
    // Secret « 12345678901234567890 » en base32
    const secret = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";
    expect(totpCode(secret, 59_000)).toBe("287082");
    expect(verifyTotp(secret, "287082", 59_000)).toBe(true);
    expect(verifyTotp(secret, "000000", 59_000)).toBe(false);
  });
});

describe("notes et partage", () => {
  it("partage direct en lecture : visible mais pas modifiable", async () => {
    const { admin, maman, frere } = await family();
    const note = createNote(admin.id, { title: "Courses", html: "<p>Pain</p>" });
    addShare(admin.id, { noteId: note.id, username: "maman", permission: "read" });
    expect(listNotes(maman.id).map((n) => n.id)).toEqual([note.id]);
    expect(listNotes(frere.id)).toHaveLength(0);
    expect(() => updateNote(maman.id, note.id, { title: "x" })).toThrow(/lecture seule/);
  });

  it("partage de dossier : les notes futures et sous-dossiers suivent", async () => {
    const { admin, maman } = await family();
    const f = createFolder(admin.id, { name: "Maison" });
    const sub = createFolder(admin.id, { name: "Travaux", parentId: f.id });
    addShare(admin.id, { folderId: f.id, username: "maman", permission: "write" });
    const later = createNote(admin.id, { title: "Peinture", folderId: sub.id });
    const seen = listNotes(maman.id);
    expect(seen.map((n) => n.id)).toContain(later.id);
    expect(seen[0].permission).toBe("write");
    expect(listFolders(maman.id).map((x) => x.name).sort()).toEqual(["Maison", "Travaux"]);
    expect(updateNote(maman.id, later.id, { html: "<p>Blanc</p>" }).text).toBe("Blanc");
  });

  it("propriétaire désactivé : ses partages disparaissent, puis reviennent", async () => {
    const { admin, maman } = await family();
    const note = createNote(maman.id, { title: "Recette" });
    addShare(maman.id, { noteId: note.id, username: "ewen", permission: "read" });
    getDb().prepare("UPDATE users SET disabled = 1 WHERE id = ?").run(maman.id);
    expect(listNotes(admin.id)).toHaveLength(0);
    getDb().prepare("UPDATE users SET disabled = 0 WHERE id = ?").run(maman.id);
    expect(listNotes(admin.id)).toHaveLength(1);
  });

  it("corbeille : disparaît pour tous, rappels annulés, restauration possible", async () => {
    const { admin, maman } = await family();
    const note = createNote(admin.id, { title: "Garage" });
    addShare(admin.id, { noteId: note.id, username: "maman", permission: "write" });
    createReminder(admin.id, { noteId: note.id, dueAt: "2030-01-01T17:00:00Z" });
    expect(() => trashNote(maman.id, note.id)).toThrow(/propriétaire/);
    trashNote(admin.id, note.id);
    expect(listNotes(maman.id)).toHaveLength(0);
    expect(listNotes(admin.id, { view: "trash" })).toHaveLength(1);
    expect(listNotes(maman.id, { view: "trash" })).toHaveLength(0);
    expect(listReminders(admin.id)).toHaveLength(0);
    restoreNote(admin.id, note.id);
    expect(listNotes(maman.id)).toHaveLength(1);
  });

  it("supprimer un dossier met ses notes à la corbeille", async () => {
    const { admin } = await family();
    const f = createFolder(admin.id, { name: "Vieux" });
    createNote(admin.id, { title: "A", folderId: f.id });
    deleteFolder(admin.id, f.id);
    expect(listNotes(admin.id)).toHaveLength(0);
    expect(listNotes(admin.id, { view: "trash" })).toHaveLength(1);
  });

  it("conflit : la dernière écriture gagne, l'autre reste dans l'historique", async () => {
    const { admin, maman } = await family();
    const note = createNote(admin.id, { title: "Liste", html: "<p>v1</p>" });
    addShare(admin.id, { noteId: note.id, username: "maman", permission: "write" });
    updateNote(admin.id, note.id, { html: "<p>v2 ewen</p>", baseUpdatedAt: note.updatedAt });
    const final = updateNote(maman.id, note.id, { html: "<p>v2 maman</p>", baseUpdatedAt: note.updatedAt });
    expect(final.text).toBe("v2 maman");
    const versions = listVersions(admin.id, note.id) as { html: string }[];
    expect(versions.map((v) => v.html)).toContain("<p>v2 ewen</p>");
  });

  it("recherche plein texte, accents ignorés", async () => {
    const { admin } = await family();
    createNote(admin.id, { title: "Idées", html: "<p>Réparer le vélo</p>" });
    createNote(admin.id, { title: "Autre", html: "<p>rien</p>" });
    expect(listNotes(admin.id, { q: "velo" }).map((n) => n.title)).toEqual(["Idées"]);
    expect(ftsQuery('a"b c')).toBe('"ab"* "c"*');
  });

  it("tags par utilisateur + épingles en premier", async () => {
    const { admin } = await family();
    const a = createNote(admin.id, { title: "A" });
    const b = createNote(admin.id, { title: "B" });
    updateNote(admin.id, a.id, { tags: ["#todo", "docs", "todo"] });
    updateNote(admin.id, b.id, { pinned: true });
    expect(listNotes(admin.id)[0].id).toBe(b.id);
    expect(listNotes(admin.id, { tag: "todo" }).map((n) => n.id)).toEqual([a.id]);
  });

  it("purge : corbeille et versions de plus de 30 jours", async () => {
    const { admin } = await family();
    const note = createNote(admin.id, { title: "Vieille" });
    trashNote(admin.id, note.id);
    getDb().prepare("UPDATE notes SET deleted_at = '2020-01-01T00:00:00Z'").run();
    expect(purgeExpired().notes).toBe(1);
    expect(listNotes(admin.id, { view: "trash" })).toHaveLength(0);
  });
});

describe("pièces jointes et historique", () => {
  it("restaurer une version fait revenir la pièce jointe supprimée", async () => {
    const { admin } = await family();
    const note = createNote(admin.id, { title: "Facture", html: "<p>voir PJ</p>" });
    const pdf = new File([new Uint8Array([0x25, 0x50, 0x44, 0x46, 1, 2])], "facture.pdf", { type: "application/pdf" });
    const img = new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1])], "photo.png", { type: "image/png" });
    const f1 = await saveUpload(admin.id, pdf, note.id);
    const f2 = await saveUpload(admin.id, img, note.id);
    updateNote(admin.id, note.id, { html: `<p>voir PJ</p><img src="${f2.url}">` });

    deleteFile(admin.id, f1.id);
    updateNote(admin.id, note.id, { html: "<p>plus d'image</p>" });
    deleteFile(admin.id, f2.id);
    expect(listNoteFiles(admin.id, note.id)).toHaveLength(0);

    const versions = listVersions(admin.id, note.id) as { id: string; html: string }[];
    const withBoth = versions.find((v) => v.html.includes(f2.url))!;
    restoreVersion(admin.id, note.id, withBoth.id);
    expect(listNoteFiles(admin.id, note.id).map((f) => f.name).sort()).toEqual(["facture.pdf", "photo.png"]);
  });
});

describe("rappels", () => {
  it("récurrence et snooze", async () => {
    const { admin } = await family();
    const note = createNote(admin.id, { title: "Poubelles" });
    const r = createReminder(admin.id, { noteId: note.id, dueAt: "2020-01-06T19:00:00Z", repeat: "weekly" });
    const next = updateReminder(admin.id, r.id, { action: "done" });
    expect(next.done).toBe(false);
    expect(Date.parse(next.dueAt)).toBeGreaterThan(Date.now());
    const snoozed = updateReminder(admin.id, r.id, { action: "snooze", minutes: 10 });
    expect(Date.parse(snoozed.dueAt) - Date.now()).toBeLessThan(11 * 60_000);
    expect(nextOccurrence("2026-01-31T10:00:00Z", "none")).toBeNull();
  });

  it("seul l'auteur voit son rappel sur une note partagée", async () => {
    const { admin, maman } = await family();
    const note = createNote(admin.id, { title: "Anniv" });
    addShare(admin.id, { noteId: note.id, username: "maman", permission: "read" });
    createReminder(maman.id, { noteId: note.id, dueAt: "2030-05-01T08:00:00Z" });
    expect(listReminders(maman.id)).toHaveLength(1);
    expect(listReminders(admin.id)).toHaveLength(0);
  });
});

describe("sécurité du contenu", () => {
  it("retire les scripts et attributs dangereux", () => {
    const html = sanitizeNoteHtml('<p onclick="x()">Hi<script>alert(1)</script></p><img src="javascript:x"><a href="javascript:y">z</a>');
    expect(html).not.toMatch(/script|onclick|javascript/);
  });

  it("garde checklists et images internes", () => {
    const html = sanitizeNoteHtml('<ul data-type="taskList"><li data-type="taskItem" data-checked="true"><label><input type="checkbox" checked></label><div><p>Pain</p></div></li></ul><img src="/api/files/abc">');
    expect(html).toContain('data-checked="true"');
    expect(html).toContain('src="/api/files/abc"');
    expect(htmlToText("<p>a</p><p>b &amp; c</p>")).toBe("a\nb & c");
    expect(htmlToText(html)).toBe("☑ Pain");
  });

  it("refuse exécutables et fichiers trop gros", () => {
    const mz = new Uint8Array([0x4d, 0x5a, 0, 0]);
    expect(() => checkUpload("photo.png", 10, mz)).toThrow(/exécutables/);
    expect(() => checkUpload("setup.exe", 10, new Uint8Array(4))).toThrow(/exécutables/);
    expect(() => checkUpload("video.mp4", 26 * 1024 * 1024, new Uint8Array(4))).toThrow(/25 Mo/);
    expect(() => checkUpload("doc.pdf", 100, new Uint8Array([0x25, 0x50, 0x44, 0x46]))).not.toThrow();
  });
});
