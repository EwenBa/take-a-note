import { listFolders } from "./folders";
import { listNotes, type NoteDto } from "./notes";

/**
 * Carte des liens (v0.2) : calculée à la volée à partir des notes visibles par l'utilisateur
 * (les siennes + celles partagées avec lui). Rien n'est stocké.
 *
 * Quatre types de liens :
 *  - folder  : note → son dossier, dossier → son dossier parent
 *  - tag     : note → tag (le tag est un nœud)
 *  - title   : le titre d'une note apparaît dans le texte d'une autre (aucun titre ignoré)
 *  - keyword : deux notes partagent au moins KEYWORD_MIN mot important (petits mots ignorés) ;
 *              weight = nombre de mots en commun, words = quelques-uns de ces mots.
 *              Pour garder la carte lisible, chaque note garde ses KEYWORD_MAX_PER_NOTE liens les plus forts.
 */

export type GraphNode = {
  id: string;
  kind: "note" | "folder" | "tag";
  label: string;
  color?: string | null;
  /** Note ou dossier appartenant à quelqu'un d'autre (contour pointillé). */
  foreign?: boolean;
  degree: number;
  /** Notes : début du texte (panneau d'aperçu), date de modification, dossier. */
  preview?: string;
  updatedAt?: string;
};

export type LinkKind = "folder" | "tag" | "title" | "keyword";
export type GraphLink = { source: string; target: string; kind: LinkKind; weight?: number; words?: string[] };
export type Graph = { nodes: GraphNode[]; links: GraphLink[]; total: number; limit: number };

export const KEYWORD_MIN = 1;
export const KEYWORD_MAX_PER_NOTE = 15;

/** Petits mots ignorés pour les liens par mots-clés (comparés sans accents, en minuscules). */
const STOPWORDS = new Set(
  `a ai aie aient aies ait alors as au aucun aucune aupres auquel aura aurai auraient aurais aurait auras aurez auriez aurions aurons auront aussi autre autres aux auxquelles auxquels avaient avais avait avant avec avez aviez avions avoir avons ayant ayez ayons bon c ca car ce ceci cela celle celles celui cependant ces cet cette ceux chacun chaque chez ci comme comment d dans de des desquelles desquels deux devrait doit donc dont du duquel elle elles en encore entre es est et etaient etais etait etant ete etes etiez etions etre eu eue eues eurent eus eusse eussent eusses eussiez eussions eut eux fait faire fais faut fois font furent fus fusse fussent fusses fussiez fussions fut ici il ils j je jusqu jusque l la laquelle le lequel les lesquelles lesquels leur leurs lors lui m ma mais me meme memes mes moi moins mon n ne ni non nos notre nous on ont or ou par parce pas peu peut plus pour pourquoi qu quand que quel quelle quelles quels qui quoi s sa sans se sera serai seraient serais serait seras serez seriez serions serons seront ses si sien sienne soi soient sois soit sommes son sont sous soyez soyons suis sur t ta te tes toi ton tous tout toute toutes tres tu un une unes uns vers voici voila vos votre vous vu y
   the and or of to in on at for with by from is are was were be been it this that these those an as not but if then so than too very can will just`
    .split(/\s+/)
    .filter(Boolean),
);

/** Minuscules, sans accents, ponctuation → espaces (les cases ☐/☑ disparaissent). */
export function normalize(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}+/gu, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

/** Mots importants d'une note : 3 lettres et plus, hors petits mots et nombres courts. */
export function keywords(text: string): Set<string> {
  const out = new Set<string>();
  for (const w of normalize(text).split(" ")) {
    if (w.length < 3 || STOPWORDS.has(w)) continue;
    if (/^\d+$/.test(w) && w.length < 4) continue;
    out.add(w);
  }
  return out;
}

export function buildGraph(userId: string, limit: number): Graph {
  const all = listNotes(userId); // déjà triées : épinglées puis plus récentes
  const notes = all.slice(0, Math.max(1, limit));
  const nodes = new Map<string, GraphNode>();
  const links: GraphLink[] = [];
  const seen = new Set<string>();
  const add = (source: string, target: string, kind: LinkKind, extra?: { weight: number; words: string[] }) => {
    const key = `${kind}:${source < target ? source + "|" + target : target + "|" + source}`;
    if (source === target || seen.has(key)) return;
    seen.add(key);
    links.push(extra ? { source, target, kind, ...extra } : { source, target, kind });
  };

  for (const n of notes) {
    nodes.set(`n:${n.id}`, {
      id: `n:${n.id}`,
      kind: "note",
      label: n.title.trim() || "Sans titre",
      color: n.color,
      foreign: n.ownerId !== userId,
      degree: 0,
      preview: n.text.slice(0, 280),
      updatedAt: n.updatedAt,
    });
  }

  // --- Dossiers (seulement ceux qui mènent à au moins une note affichée) ---
  const folders = new Map(listFolders(userId).map((f) => [f.id, f]));
  const addFolderChain = (id: string) => {
    let cur = folders.get(id);
    while (cur && !nodes.has(`f:${cur.id}`)) {
      nodes.set(`f:${cur.id}`, { id: `f:${cur.id}`, kind: "folder", label: cur.name, foreign: cur.ownerId !== userId, degree: 0 });
      const parent = cur.parentId ? folders.get(cur.parentId) : undefined;
      if (parent) add(`f:${cur.id}`, `f:${parent.id}`, "folder");
      cur = parent;
    }
  };
  for (const n of notes) {
    if (n.folderId && folders.has(n.folderId)) {
      addFolderChain(n.folderId);
      add(`n:${n.id}`, `f:${n.folderId}`, "folder");
    }
  }

  // --- Tags ---
  for (const n of notes) {
    for (const t of n.tags) {
      const id = `t:${t}`;
      if (!nodes.has(id)) nodes.set(id, { id, kind: "tag", label: `#${t}`, degree: 0 });
      add(`n:${n.id}`, id, "tag");
    }
  }

  // --- Titres cités (mot entier, sans accents ni casse) ---
  const texts = notes.map((n) => ` ${normalize(n.text)} `);
  const titles = notes.map((n) => normalize(n.title));
  for (let i = 0; i < notes.length; i++) {
    const t = titles[i];
    if (!t) continue;
    const needle = ` ${t} `;
    for (let j = 0; j < notes.length; j++) {
      if (i !== j && texts[j].includes(needle)) add(`n:${notes[j].id}`, `n:${notes[i].id}`, "title");
    }
  }

  // --- Mots-clés en commun ---
  const kw = notes.map((n: NoteDto) => keywords(`${n.title} ${n.text}`));
  type Cand = { i: number; j: number; words: string[] };
  const cands: Cand[] = [];
  for (let i = 0; i < notes.length; i++) {
    if (kw[i].size < KEYWORD_MIN) continue;
    for (let j = i + 1; j < notes.length; j++) {
      if (kw[j].size < KEYWORD_MIN) continue;
      const [small, big] = kw[i].size <= kw[j].size ? [kw[i], kw[j]] : [kw[j], kw[i]];
      const words: string[] = [];
      for (const w of small) if (big.has(w)) words.push(w);
      if (words.length >= KEYWORD_MIN) cands.push({ i, j, words });
    }
  }
  // Chaque note garde ses liens les plus forts ; un lien est gardé s'il est dans le haut du classement d'une des deux notes.
  const perNote = new Map<number, Cand[]>();
  for (const c of cands) {
    for (const k of [c.i, c.j]) {
      if (!perNote.has(k)) perNote.set(k, []);
      perNote.get(k)!.push(c);
    }
  }
  const keep = new Set<Cand>();
  for (const list of perNote.values()) {
    list.sort((a, b) => b.words.length - a.words.length);
    for (const c of list.slice(0, KEYWORD_MAX_PER_NOTE)) keep.add(c);
  }
  for (const c of cands) {
    if (!keep.has(c)) continue;
    const words = c.words.sort((a, b) => b.length - a.length).slice(0, 6);
    add(`n:${notes[c.i].id}`, `n:${notes[c.j].id}`, "keyword", { weight: c.words.length, words });
  }

  for (const l of links) {
    nodes.get(l.source)!.degree++;
    nodes.get(l.target)!.degree++;
  }
  return { nodes: [...nodes.values()], links, total: all.length, limit };
}
