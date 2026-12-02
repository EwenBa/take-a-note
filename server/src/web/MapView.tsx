"use client";

import { useEffect, useRef, useState } from "react";
import { api } from "./api";
import { Icon } from "./icons";

/** Carte des liens (v0.2) : graphe force-dirigé dessiné sur un canvas, sans dépendance. */

type Kind = "note" | "folder" | "tag";
type LinkKind = "folder" | "tag" | "title" | "keyword";
type GNode = { id: string; kind: Kind; label: string; color?: string | null; foreign?: boolean; degree: number };
type GLink = { source: string; target: string; kind: LinkKind; weight?: number };
type Graph = { nodes: GNode[]; links: GLink[]; total: number; limit: number };

type SimNode = GNode & { x: number; y: number; vx: number; vy: number; r: number };
type SimLink = { s: SimNode; t: SimNode; kind: LinkKind };

const NOTE_COLORS: Record<string, string> = {
  coral: "#e5553a", yellow: "#d9a400", green: "#2f9e5b", teal: "#1a9c8f",
  blue: "#3b78e7", purple: "#8458d6", pink: "#d6498a", gray: "#8a8790",
};
const KIND_COLORS: Record<Kind, string> = { note: "#e5553a", folder: "#3b78e7", tag: "#2f9e5b" };
const LINK_INFO: Record<LinkKind, { label: string; color: string; dash?: number[] }> = {
  folder: { label: "Dossiers", color: "#3b78e7" },
  tag: { label: "Tags", color: "#2f9e5b" },
  title: { label: "Titres cités", color: "#e5553a" },
  keyword: { label: "Mots en commun", color: "#8458d6", dash: [4, 4] },
};

const radius = (degree: number) => Math.min(24, 5 + Math.sqrt(degree) * 2.4);
const nodeColor = (n: GNode) => (n.kind === "note" && n.color ? NOTE_COLORS[n.color] ?? KIND_COLORS.note : KIND_COLORS[n.kind]);

export function MapView({ onOpen }: { onOpen: (noteId: string) => void }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const [graph, setGraph] = useState<Graph | null>(null);
  const [error, setError] = useState("");
  const [filters, setFilters] = useState<Record<LinkKind, boolean>>({ folder: true, tag: true, title: true, keyword: true });
  const [hoverLabel, setHoverLabel] = useState<string | null>(null);
  const onOpenRef = useRef(onOpen);
  useEffect(() => {
    onOpenRef.current = onOpen;
  }, [onOpen]);

  useEffect(() => {
    api<Graph>("/api/graph").then(setGraph).catch((e) => setError((e as Error).message));
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    const wrap = wrapRef.current;
    if (!graph || !canvas || !wrap) return;
    const ctx = canvas.getContext("2d")!;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    // --- Données de simulation (seulement les nœuds reliés par un lien affiché, + notes isolées) ---
    const visibleLinks = graph.links.filter((l) => filters[l.kind]);
    const used = new Set<string>();
    for (const l of visibleLinks) {
      used.add(l.source);
      used.add(l.target);
    }
    const n0 = graph.nodes.filter((n) => n.kind === "note" || used.has(n.id));
    const spread = Math.sqrt(n0.length) * 40;
    const nodes: SimNode[] = n0.map((n, i) => {
      const a = i * 2.399963; // spirale de Fibonacci : départ régulier, pas de hasard
      const d = spread * Math.sqrt((i + 0.5) / n0.length);
      return { ...n, x: Math.cos(a) * d, y: Math.sin(a) * d, vx: 0, vy: 0, r: radius(n.degree) };
    });
    const byId = new Map(nodes.map((n) => [n.id, n]));
    const links: SimLink[] = visibleLinks
      .map((l) => ({ s: byId.get(l.source)!, t: byId.get(l.target)!, kind: l.kind }))
      .filter((l) => l.s && l.t);
    const neighbors = new Map<string, Set<string>>();
    for (const l of links) {
      if (!neighbors.has(l.s.id)) neighbors.set(l.s.id, new Set());
      if (!neighbors.has(l.t.id)) neighbors.set(l.t.id, new Set());
      neighbors.get(l.s.id)!.add(l.t.id);
      neighbors.get(l.t.id)!.add(l.s.id);
    }

    // --- Vue (pan / zoom) ---
    let scale = 1;
    let ox = 0;
    let oy = 0;
    let hover: SimNode | null = null;
    let alpha = 1;
    let raf = 0;
    let dpr = 1;
    let w = 0;
    let h = 0;

    const resize = () => {
      dpr = window.devicePixelRatio || 1;
      w = wrap.clientWidth;
      h = wrap.clientHeight;
      canvas.width = w * dpr;
      canvas.height = h * dpr;
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
      draw();
    };

    const tick = () => {
      const k = 0.08 * alpha;
      // Répulsion (O(n²), suffisant jusqu'à quelques milliers de nœuds)
      for (let i = 0; i < nodes.length; i++) {
        const a = nodes[i];
        for (let j = i + 1; j < nodes.length; j++) {
          const b = nodes[j];
          let dx = a.x - b.x;
          let dy = a.y - b.y;
          let d2 = dx * dx + dy * dy;
          if (d2 === 0) {
            dx = 0.1;
            dy = 0.1;
            d2 = 0.02;
          }
          if (d2 > 250_000) continue;
          const f = (900 * k) / d2;
          a.vx += dx * f;
          a.vy += dy * f;
          b.vx -= dx * f;
          b.vy -= dy * f;
        }
      }
      // Ressorts
      for (const l of links) {
        const dx = l.t.x - l.s.x;
        const dy = l.t.y - l.s.y;
        const d = Math.sqrt(dx * dx + dy * dy) || 1;
        const rest = l.kind === "keyword" ? 90 : 60;
        const f = ((d - rest) / d) * 0.06 * alpha;
        l.s.vx += dx * f;
        l.s.vy += dy * f;
        l.t.vx -= dx * f;
        l.t.vy -= dy * f;
      }
      // Gravité vers le centre + amortissement
      for (const n of nodes) {
        n.vx -= n.x * 0.004 * alpha;
        n.vy -= n.y * 0.004 * alpha;
        n.vx *= 0.6;
        n.vy *= 0.6;
        n.x += n.vx;
        n.y += n.vy;
      }
      alpha *= 0.985;
    };

    const fit = () => {
      if (!nodes.length) return;
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      for (const n of nodes) {
        minX = Math.min(minX, n.x - n.r);
        minY = Math.min(minY, n.y - n.r);
        maxX = Math.max(maxX, n.x + n.r);
        maxY = Math.max(maxY, n.y + n.r);
      }
      scale = Math.min(2, Math.min(w / (maxX - minX + 80), h / (maxY - minY + 80)));
      ox = w / 2 - ((minX + maxX) / 2) * scale;
      oy = h / 2 - ((minY + maxY) / 2) * scale;
    };

    function draw() {
      const css = getComputedStyle(document.documentElement);
      const text = css.getPropertyValue("--text").trim() || "#1c1b22";
      const surface = css.getPropertyValue("--surface").trim() || "#fff";
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      ctx.translate(ox, oy);
      ctx.scale(scale, scale);
      const focus = hover ? neighbors.get(hover.id) ?? new Set<string>() : null;
      const lit = (n: SimNode) => !focus || n === hover || focus.has(n.id);

      for (const l of links) {
        const on = !focus || l.s === hover || l.t === hover;
        const info = LINK_INFO[l.kind];
        ctx.globalAlpha = on ? (focus ? 0.9 : 0.35) : 0.06;
        ctx.strokeStyle = info.color;
        ctx.lineWidth = (on && focus ? 2 : 1) / Math.sqrt(scale);
        ctx.setLineDash(info.dash ? info.dash.map((d) => d / scale) : []);
        ctx.beginPath();
        ctx.moveTo(l.s.x, l.s.y);
        ctx.lineTo(l.t.x, l.t.y);
        ctx.stroke();
      }
      ctx.setLineDash([]);

      for (const n of nodes) {
        ctx.globalAlpha = lit(n) ? 1 : 0.15;
        ctx.fillStyle = nodeColor(n);
        ctx.beginPath();
        if (n.kind === "folder") ctx.roundRect(n.x - n.r, n.y - n.r, n.r * 2, n.r * 2, n.r * 0.35);
        else if (n.kind === "tag") {
          ctx.moveTo(n.x, n.y - n.r * 1.15);
          ctx.lineTo(n.x + n.r * 1.15, n.y);
          ctx.lineTo(n.x, n.y + n.r * 1.15);
          ctx.lineTo(n.x - n.r * 1.15, n.y);
          ctx.closePath();
        } else ctx.arc(n.x, n.y, n.r, 0, Math.PI * 2);
        if (n.foreign) {
          // Note ou dossier de quelqu'un d'autre : contour pointillé, intérieur clair
          ctx.fillStyle = surface;
          ctx.fill();
          ctx.strokeStyle = nodeColor(n);
          ctx.lineWidth = 2.2;
          ctx.setLineDash([3, 2.5]);
          ctx.stroke();
          ctx.setLineDash([]);
        } else ctx.fill();
        if (n === hover) {
          ctx.strokeStyle = text;
          ctx.lineWidth = 2 / scale;
          ctx.stroke();
        }
      }

      // Étiquettes : nœud survolé et ses voisins, gros nœuds, ou tout quand on zoome
      ctx.font = `${12 / scale}px Inter Variable, system-ui, sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "top";
      for (const n of nodes) {
        const show = focus ? lit(n) : scale > 1.3 || n.r > 12;
        if (!show) continue;
        ctx.globalAlpha = 1;
        const label = n.label.length > 32 ? `${n.label.slice(0, 30)}…` : n.label;
        ctx.lineWidth = 3 / scale;
        ctx.strokeStyle = surface;
        ctx.strokeText(label, n.x, n.y + n.r + 3 / scale);
        ctx.fillStyle = text;
        ctx.fillText(label, n.x, n.y + n.r + 3 / scale);
      }
      ctx.globalAlpha = 1;
    }

    const loop = () => {
      tick();
      tick();
      if (alpha > 0.4) fit();
      draw();
      if (alpha > 0.02) raf = requestAnimationFrame(loop);
    };

    resize();
    if (reduced || nodes.length > 1500) {
      // Pas d'animation : on calcule la disposition d'un coup puis on dessine.
      while (alpha > 0.02) tick();
      fit();
      draw();
    } else {
      raf = requestAnimationFrame(loop);
    }

    // --- Interactions ---
    const toWorld = (e: { clientX: number; clientY: number }) => {
      const rect = canvas.getBoundingClientRect();
      return { x: (e.clientX - rect.left - ox) / scale, y: (e.clientY - rect.top - oy) / scale };
    };
    const pick = (e: MouseEvent) => {
      const p = toWorld(e);
      let best: SimNode | null = null;
      let bestD = Infinity;
      for (const n of nodes) {
        const d = Math.hypot(n.x - p.x, n.y - p.y);
        if (d < n.r + 4 / scale && d < bestD) {
          best = n;
          bestD = d;
        }
      }
      return best;
    };
    let drag: { x: number; y: number; ox: number; oy: number; moved: boolean } | null = null;
    const onDown = (e: MouseEvent) => {
      drag = { x: e.clientX, y: e.clientY, ox, oy, moved: false };
    };
    const onMove = (e: MouseEvent) => {
      if (!drag && e.target !== canvas) return;
      if (drag) {
        const dx = e.clientX - drag.x;
        const dy = e.clientY - drag.y;
        if (Math.abs(dx) + Math.abs(dy) > 3) drag.moved = true;
        if (drag.moved) {
          ox = drag.ox + dx;
          oy = drag.oy + dy;
          draw();
          return;
        }
      }
      const n = pick(e);
      if (n !== hover) {
        hover = n;
        canvas.style.cursor = n?.kind === "note" ? "pointer" : n ? "default" : "grab";
        setHoverLabel(n ? `${n.label} · ${n.degree} lien${n.degree > 1 ? "s" : ""}` : null);
        draw();
      }
    };
    const onUp = (e: MouseEvent) => {
      const wasDrag = drag?.moved;
      drag = null;
      if (wasDrag || e.target !== canvas) return;
      const n = pick(e);
      if (n?.kind === "note") onOpenRef.current(n.id.slice(2));
    };
    const onLeave = () => {
      drag = null;
      if (hover) {
        hover = null;
        setHoverLabel(null);
        draw();
      }
    };
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = canvas.getBoundingClientRect();
      const mx = e.clientX - rect.left;
      const my = e.clientY - rect.top;
      const next = Math.min(6, Math.max(0.1, scale * Math.exp(-e.deltaY * 0.0015)));
      ox = mx - ((mx - ox) / scale) * next;
      oy = my - ((my - oy) / scale) * next;
      scale = next;
      alpha = Math.min(alpha, 0.39); // l'utilisateur a pris la main : plus de recadrage auto
      draw();
    };

    canvas.addEventListener("pointerdown", onDown);
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    canvas.addEventListener("pointerleave", onLeave);
    canvas.addEventListener("wheel", onWheel, { passive: false });
    const ro = new ResizeObserver(resize);
    ro.observe(wrap);
    return () => {
      cancelAnimationFrame(raf);
      canvas.removeEventListener("pointerdown", onDown);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      canvas.removeEventListener("pointerleave", onLeave);
      canvas.removeEventListener("wheel", onWheel);
      ro.disconnect();
    };
  }, [graph, filters]);

  if (error) return <p className="error">{error}</p>;
  const counts = graph ? (Object.keys(LINK_INFO) as LinkKind[]).map((k) => graph.links.filter((l) => l.kind === k).length) : [];
  const shown = graph?.nodes.filter((n) => n.kind === "note").length ?? 0;

  return (
    <div className="map-page fade-in">
      <div className="map-toolbar">
        {(Object.keys(LINK_INFO) as LinkKind[]).map((k, i) => (
          <label key={k} className={`map-filter${filters[k] ? " on" : ""}`}>
            <input type="checkbox" checked={filters[k]} onChange={(e) => setFilters((f) => ({ ...f, [k]: e.target.checked }))} />
            <span className="dot" style={{ background: LINK_INFO[k].color }} /> {LINK_INFO[k].label}
            {graph && <span className="muted small-text">{counts[i]}</span>}
          </label>
        ))}
        <span className="map-legend muted small-text">
          <span className="shape note" /> note <span className="shape folder" /> dossier <span className="shape tag" /> tag <span className="shape foreign" /> partagée avec moi
        </span>
      </div>
      {graph && graph.total > shown && (
        <p className="muted small-text" style={{ margin: 0 }}>
          {shown} notes affichées sur {graph.total} (les plus récentes). La limite se règle dans Réglages.
        </p>
      )}
      <div className="map-canvas" ref={wrapRef}>
        {!graph && <div className="empty"><Icon name="map" size={40} /><p>Calcul de la carte…</p></div>}
        {graph && shown === 0 && <div className="empty"><Icon name="map" size={40} /><p>Aucune note à relier pour l&apos;instant.</p></div>}
        <canvas ref={canvasRef} aria-label="Carte des liens entre les notes" />
        {hoverLabel && <div className="map-tip">{hoverLabel}</div>}
      </div>
    </div>
  );
}
