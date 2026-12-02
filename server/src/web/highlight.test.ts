import { describe, expect, it } from "vitest";
import { previewAround, splitHighlight } from "./api";

describe("surbrillance de la recherche", () => {
  it("ignore accents et casse, début de mot seulement", () => {
    const parts = splitHighlight("Le Pâté et un compaté", "pate");
    expect(parts.filter((p) => p.hit).map((p) => p.text)).toEqual(["Pâté"]);
  });
  it("aperçu centré sur le mot trouvé loin dans le texte", () => {
    expect(previewAround(`${"a ".repeat(400)}cible`, "cible", 100)).toContain("cible");
  });
});
