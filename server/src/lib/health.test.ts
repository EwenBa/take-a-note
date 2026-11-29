import { mkdtemp, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { getDataDir, getPaths, MAX_UPLOAD_BYTES } from "./config";
import { checkHealth, getVersion } from "./health";

let tmp: string;

beforeEach(async () => {
  tmp = await mkdtemp(path.join(tmpdir(), "take-a-note-"));
});

afterEach(async () => {
  await rm(tmp, { recursive: true, force: true });
});

describe("config", () => {
  it("utilise ./data par défaut", () => {
    expect(getDataDir({})).toBe(path.resolve("./data"));
  });

  it("ignore un DATA_DIR vide", () => {
    expect(getDataDir({ DATA_DIR: "  " })).toBe(path.resolve("./data"));
  });

  it("range la BDD et les uploads dans DATA_DIR", () => {
    const paths = getPaths({ DATA_DIR: "/data" });
    expect(paths.database).toBe("/data/notes.db");
    expect(paths.uploads).toBe("/data/uploads");
  });

  it("limite les pièces jointes à 25 Mo", () => {
    expect(MAX_UPLOAD_BYTES).toBe(26_214_400);
  });
});

describe("checkHealth", () => {
  it("crée le dossier uploads et répond ok", async () => {
    const dataDir = path.join(tmp, "data");
    const report = await checkHealth({ DATA_DIR: dataDir }, new Date("2026-11-29T12:00:00Z"));

    expect(report.status).toBe("ok");
    expect(report.dataWritable).toBe(true);
    expect(report.time).toBe("2026-11-29T12:00:00.000Z");
    expect((await stat(path.join(dataDir, "uploads"))).isDirectory()).toBe(true);
  });

  it("répond error si DATA_DIR est un fichier", async () => {
    const notADir = path.join(tmp, "fichier");
    await writeFile(notADir, "x");
    const report = await checkHealth({ DATA_DIR: notADir });

    expect(report.status).toBe("error");
    expect(report.dataWritable).toBe(false);
    expect(report.error).toBeTruthy();
  });

  it("prend APP_VERSION en priorité", () => {
    expect(getVersion({ APP_VERSION: "1.2.3" })).toBe("1.2.3");
    expect(getVersion({})).toMatch(/^\d+\.\d+\.\d+/);
  });
});
