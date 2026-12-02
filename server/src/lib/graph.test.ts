import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createUser, resetRateLimitForTests, setupFirstAdmin } from "./auth";
import { openDatabase, setDbForTests } from "./db";
import { createFolder } from "./folders";
import { buildGraph, keywords } from "./graph";
import { createNote, setTags } from "./notes";
import { addShare } from "./shares";

let dataDir: string;
beforeEach(() => {
  dataDir = mkdtempSync(path.join(tmpdir(), "tan-g-"));
  process.env.DATA_DIR = dataDir;
  setDbForTests(openDatabase(":memory:"));
  resetRateLimitForTests();
});
afterEach(() => {
  setDbForTests(undefined);
  rmSync(dataDir, { recursive: true, force: true });
});

const has = (g: ReturnType<typeof buildGraph>, kind: string, a: string, b: string) =>
  g.links.some((l) => l.kind === kind && ((l.source === a && l.target === b) || (l.source === b && l.target === a)));

describe("carte des liens", () => {
  it("mots-clés : petits mots ignorés", () => {
    expect([...keywords("Le chat et la souris dans le jardin")].sort()).toEqual(["chat", "jardin", "souris"]);
  });

  it("dossiers, tags, titres cités, mots-clés", async () => {
    const me = await setupFirstAdmin({ username: "ewen", password: "motdepasse1" });
    const parent = createFolder(me.id, { name: "Maison" });
    const child = createFolder(me.id, { name: "Cuisine", parentId: parent.id });
    const a = createNote(me.id, { title: "Pain au levain", html: "<p>farine eau sel levain four</p>", folderId: child.id });
    const b = createNote(me.id, { title: "Courses", html: "<p>Penser au pain au levain</p>" });
    const c = createNote(me.id, { title: "Pizza", html: "<p>farine eau sel tomate four</p>" });
    setTags(me.id, a.id, ["recette"]);
    setTags(me.id, c.id, ["recette"]);
    const g = buildGraph(me.id, 500);
    expect(has(g, "folder", `n:${a.id}`, `f:${child.id}`)).toBe(true);
    expect(has(g, "folder", `f:${child.id}`, `f:${parent.id}`)).toBe(true);
    expect(has(g, "tag", `n:${a.id}`, "t:recette")).toBe(true);
    expect(has(g, "title", `n:${b.id}`, `n:${a.id}`)).toBe(true);
    expect(has(g, "keyword", `n:${a.id}`, `n:${c.id}`)).toBe(true);
    expect(has(g, "keyword", `n:${b.id}`, `n:${c.id}`)).toBe(false);
    expect(g.links.find((l) => l.kind === "keyword" && [l.source, l.target].sort().join() === [`n:${a.id}`, `n:${c.id}`].sort().join())?.weight).toBe(4);
  });

  it("un seul mot en commun suffit (ex. « stats »)", async () => {
    const me = await setupFirstAdmin({ username: "ewen", password: "motdepasse1" });
    const a = createNote(me.id, { title: "Valorant", html: "<p>Mes stats de la saison</p>" });
    const b = createNote(me.id, { title: "Serveur", html: "<p>Les stats du CPU</p>" });
    const g = buildGraph(me.id, 500);
    expect(has(g, "keyword", `n:${a.id}`, `n:${b.id}`)).toBe(true);
    expect(g.links.find((l) => l.kind === "keyword")?.words).toEqual(["stats"]);
  });

  it("notes partagées visibles et marquées, notes privées des autres absentes, limite", async () => {
    const me = await setupFirstAdmin({ username: "ewen", password: "motdepasse1" });
    const other = await createUser({ username: "maman", password: "motdepasse2" });
    const shared = createNote(other.id, { title: "Liste partagée", html: "" });
    const secret = createNote(other.id, { title: "Secret", html: "" });
    addShare(other.id, { noteId: shared.id, username: "ewen", permission: "read" });
    createNote(me.id, { title: "Mienne", html: "<p>Secret</p>" });
    const g = buildGraph(me.id, 500);
    expect(g.nodes.find((n) => n.id === `n:${shared.id}`)?.foreign).toBe(true);
    expect(g.nodes.some((n) => n.id === `n:${secret.id}`)).toBe(false);
    expect(buildGraph(me.id, 1).nodes.filter((n) => n.kind === "note")).toHaveLength(1);
    expect(buildGraph(me.id, 1).total).toBe(2);
  });
});
