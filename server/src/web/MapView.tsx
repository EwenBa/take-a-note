"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { api, relative } from "./api";
import { Icon } from "./icons";
import { LINK_COLORS, MapEngine, nodeColor, type GLink, type GNode, type Graph, type LinkKind } from "./mapEngine";

/**
 * Carte des liens (v0.2, refonte) : carte intégrée aux couleurs de l'appli,
 * recherche d'une note, filtres, panneau d'aperçu au clic, zoom / recentrer, nœuds déplaçables.
 */

const LINK_LABELS: Record<LinkKind, string> = { folder: "Dossiers", tag: "Tags", title: "Titres cités", keyword: "Mots en commun" };
const KINDS = Object.keys(LINK_LABELS) as LinkKind[];
const fold = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

export function MapView({ onOpen }: { onOpen: (noteId: string) => void }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const engineRef = useRef<MapEngine | null>(null);
  const [graph, setGraph] = useState<Graph | null>(null);
  const [error, setError] = useState("");
  const [filters, setFilters] = useState<Record<LinkKind, boolean>>({ folder: true, tag: true, title: true, keyword: true });
  const [hoverId, setHoverId] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const onOpenRef = useRef(onOpen);
  useEffect(() => {
    onOpenRef.current = onOpen;
  }, [onOpen]);

  useEffect(() => {
    api<Graph>("/api/graph").then(setGraph).catch((e) => setError((e as Error).message));
  }, []);

  // Le moteur est créé une fois par graphe ; les filtres lui sont passés ensuite.
  useEffect(() => {
    if (!graph || !canvasRef.current || !wrapRef.current) return;
    const engine = new MapEngine(
      canvasRef.current,
      wrapRef.current,
      graph,
      { onHover: setHoverId, onSelect: setSelectedId, onOpen: (id) => onOpenRef.current(id) },
      window.matchMedia("(prefers-reduced-motion: reduce)").matches,
    );
    engineRef.current = engine;
    return () => {
      engine.destroy();
      engineRef.current = null;
    };
  }, [graph]);

  useEffect(() => {
    engineRef.current?.setFilters(filters);
  }, [filters]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && selectedId && !(e.target instanceof HTMLInputElement)) {
        setSelectedId(null);
        engineRef.current?.select(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selectedId]);

  const index = useMemo(() => {
    const nodes = new Map<string, GNode>();
    const links = new Map<string, GLink[]>();
    for (const n of graph?.nodes ?? []) nodes.set(n.id, n);
    for (const l of graph?.links ?? []) {
      for (const k of [l.source, l.target]) {
        if (!links.has(k)) links.set(k, []);
        links.get(k)!.push(l);
      }
    }
    return { nodes, links };
  }, [graph]);

  const counts = useMemo(() => {
    const c: Record<LinkKind, number> = { folder: 0, tag: 0, title: 0, keyword: 0 };
    for (const l of graph?.links ?? []) c[l.kind]++;
    return c;
  }, [graph]);

  if (error) return <p className="error">{error}</p>;
  const notesShown = graph?.nodes.filter((n) => n.kind === "note").length ?? 0;
  const linksShown = graph?.links.filter((l) => filters[l.kind]).length ?? 0;
  const selected = selectedId ? index.nodes.get(selectedId) ?? null : null;
  const hovered = hoverId && hoverId !== selectedId ? index.nodes.get(hoverId) ?? null : null;
  const focus = (id: string) => engineRef.current?.focus(id);

  return (
    <div className="map-page fade-in">
      <div className={`map-shell${selected ? " with-panel" : ""}`}>
        <div className="map-stage" ref={wrapRef}>
          <canvas ref={canvasRef} aria-label="Carte des liens entre les notes" />

          <div className="map-top">
            <MapSearch nodes={graph?.nodes ?? []} onPick={focus} />
            <div className="map-filters" role="group" aria-label="Types de liens affichés">
              {KINDS.map((k) => (
                <button
                  key={k}
                  type="button"
                  className={`map-chip${filters[k] ? " on" : ""}`}
                  aria-pressed={filters[k]}
                  onClick={() => setFilters((f) => ({ ...f, [k]: !f[k] }))}
                  title={filters[k] ? `Masquer les liens « ${LINK_LABELS[k]} »` : `Afficher les liens « ${LINK_LABELS[k]} »`}
                >
                  <span className={`swatch-line ${k}`} style={{ "--c": LINK_COLORS[k] } as React.CSSProperties} />
                  {LINK_LABELS[k]}
                  <span className="count">{counts[k]}</span>
                </button>
              ))}
            </div>
          </div>

          {hovered && (
            <div className="map-hovercard">
              <NodeBadge node={hovered} />
              <strong>{hovered.label}</strong>
              <span className="muted">· {hovered.degree} lien{hovered.degree > 1 ? "s" : ""}</span>
            </div>
          )}

          <div className="map-bottom">
            <div className="map-legend">
              <span><i className="lg note" />Note</span>
              <span><i className="lg folder" />Dossier</span>
              <span><i className="lg tag" />Tag</span>
              <span><i className="lg foreign" />Partagée avec moi</span>
              {graph && (
                <span className="muted" title={graph.total > notesShown ? "Les notes les plus récentes sont affichées · limite réglable dans Réglages" : undefined}>
                  {notesShown}
                  {graph.total > notesShown ? ` / ${graph.total}` : ""} notes · {linksShown} liens
                </span>
              )}
            </div>
            <div className="map-zoom" role="group" aria-label="Vue">
              <button type="button" onClick={() => engineRef.current?.zoomBy(1.3)} title="Zoomer" aria-label="Zoomer"><Icon name="plus" size={18} /></button>
              <button type="button" onClick={() => engineRef.current?.zoomBy(1 / 1.3)} title="Dézoomer" aria-label="Dézoomer"><Icon name="minus" size={18} /></button>
              <button type="button" onClick={() => engineRef.current?.fit()} title="Recentrer" aria-label="Recentrer"><Icon name="fit" size={18} /></button>
              <button type="button" onClick={() => engineRef.current?.reset()} title="Réorganiser (libère les nœuds déplacés)" aria-label="Réorganiser"><Icon name="shuffle" size={18} /></button>
            </div>
          </div>

          {!graph && <div className="map-empty"><Icon name="map" size={36} /><p>Calcul de la carte…</p></div>}
          {graph && notesShown === 0 && <div className="map-empty"><Icon name="map" size={36} /><p>Aucune note à relier pour l&apos;instant.</p></div>}
        </div>

        {selected && (
          <NodePanel
            key={selected.id}
            node={selected}
            links={(index.links.get(selected.id) ?? []).filter((l) => filters[l.kind])}
            nodes={index.nodes}
            onFocus={focus}
            onOpen={(id) => onOpenRef.current(id)}
            onClose={() => {
              setSelectedId(null);
              engineRef.current?.select(null);
            }}
          />
        )}
      </div>
      <p className="map-hint muted">Clic : aperçu · double-clic : ouvrir · glisser un point pour le déplacer · glisser le fond pour se déplacer · molette : zoom</p>
    </div>
  );
}

function NodeBadge({ node }: { node: Pick<GNode, "kind" | "color" | "foreign"> }) {
  return <i className={`node-badge ${node.kind}${node.foreign ? " foreign" : ""}`} style={{ "--c": nodeColor(node) } as React.CSSProperties} />;
}

/** Recherche d'une note / d'un dossier / d'un tag : la carte se centre dessus. */
function MapSearch({ nodes, onPick }: { nodes: GNode[]; onPick: (id: string) => void }) {
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const results = useMemo(() => {
    const f = fold(q.trim());
    if (!f) return [];
    return nodes
      .filter((n) => fold(n.label).includes(f))
      .sort((a, b) => Number(fold(b.label).startsWith(f)) - Number(fold(a.label).startsWith(f)) || b.degree - a.degree)
      .slice(0, 8);
  }, [q, nodes]);
  const pick = (n: GNode) => {
    onPick(n.id);
    setQ("");
    setOpen(false);
  };
  return (
    <div className="map-search">
      <Icon name="search" size={16} />
      <input
        value={q}
        placeholder="Trouver une note, un dossier, un tag…"
        aria-label="Trouver sur la carte"
        onChange={(e) => {
          setQ(e.target.value);
          setOpen(true);
          setActive(0);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 120)}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setActive((a) => Math.min(results.length - 1, a + 1));
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setActive((a) => Math.max(0, a - 1));
          } else if (e.key === "Enter" && results[active]) pick(results[active]);
          else if (e.key === "Escape") {
            setQ("");
            (e.target as HTMLInputElement).blur();
          }
        }}
      />
      {open && q.trim() && (
        <div className="map-results" role="listbox">
          {results.length === 0 && <div className="empty-row muted">Rien trouvé</div>}
          {results.map((n, i) => (
            <button
              key={n.id}
              type="button"
              role="option"
              aria-selected={i === active}
              className={i === active ? "active" : ""}
              onMouseEnter={() => setActive(i)}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => pick(n)}
            >
              <NodeBadge node={n} />
              <span className="label">{n.label}</span>
              <span className="muted">{n.degree}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** Panneau d'aperçu : la note (ou le dossier / tag), ses liens groupés par type, bouton Ouvrir. */
function NodePanel({
  node, links, nodes, onFocus, onOpen, onClose,
}: {
  node: GNode;
  links: GLink[];
  nodes: Map<string, GNode>;
  onFocus: (id: string) => void;
  onOpen: (noteId: string) => void;
  onClose: () => void;
}) {
  const groups = KINDS.map((k) => ({
    kind: k,
    items: links
      .filter((l) => l.kind === k)
      .map((l) => ({ link: l, other: nodes.get(l.source === node.id ? l.target : l.source)! }))
      .filter((x) => x.other)
      .sort((a, b) => (b.link.weight ?? 0) - (a.link.weight ?? 0) || a.other.label.localeCompare(b.other.label)),
  })).filter((g) => g.items.length);
  const kindLabel = node.kind === "note" ? (node.foreign ? "Note partagée avec moi" : "Note") : node.kind === "folder" ? "Dossier" : "Tag";

  return (
    <aside className="map-panel" aria-label="Aperçu">
      <header>
        <div className="kind"><NodeBadge node={node} /> {kindLabel}</div>
        <button type="button" className="icon-btn" onClick={onClose} aria-label="Fermer l'aperçu"><Icon name="close" size={18} /></button>
      </header>
      <h3>{node.label}</h3>
      {node.kind === "note" && (
        <>
          {node.updatedAt && <p className="muted small-text">Modifiée {relative(node.updatedAt)}</p>}
          <p className={`preview${node.preview ? "" : " muted"}`}>{node.preview || "Note vide"}</p>
          <button type="button" className="btn primary open-btn" onClick={() => onOpen(node.id.slice(2))}>
            <Icon name="open" size={16} /> Ouvrir la note
          </button>
        </>
      )}
      <div className="links">
        <h4>{links.length} lien{links.length > 1 ? "s" : ""}</h4>
        {groups.length === 0 && <p className="muted small-text">Aucun lien avec les filtres actuels.</p>}
        {groups.map((g) => (
          <section key={g.kind}>
            <div className="group-title">
              <span className={`swatch-line ${g.kind}`} style={{ "--c": LINK_COLORS[g.kind] } as React.CSSProperties} />
              {LINK_LABELS[g.kind]} <span className="muted">{g.items.length}</span>
            </div>
            <ul>
              {g.items.map(({ link, other }) => (
                <li key={other.id}>
                  <button type="button" onClick={() => onFocus(other.id)}>
                    <NodeBadge node={other} />
                    <span className="label">{other.label}</span>
                    {link.kind === "title" && <span className="muted small-text">{link.source === node.id ? "cite" : "cité par"}</span>}
                  </button>
                  {link.words && link.words.length > 0 && (
                    <div className="words">
                      {link.words.map((w) => <span key={w}>{w}</span>)}
                      {(link.weight ?? 0) > link.words.length && <span className="more">+{(link.weight ?? 0) - link.words.length}</span>}
                    </div>
                  )}
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </aside>
  );
}
