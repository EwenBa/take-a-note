/**
 * Moteur de la carte des liens : simulation force-dirigée + rendu canvas + interactions
 * (survol, sélection, glisser un nœud, déplacer la vue, zoom). Sans dépendance.
 * Le composant React (MapView) ne s'occupe que des panneaux autour.
 */

export type NodeKind = "note" | "folder" | "tag";
export type LinkKind = "folder" | "tag" | "title" | "keyword";
export type GNode = {
  id: string;
  kind: NodeKind;
  label: string;
  color?: string | null;
  foreign?: boolean;
  degree: number;
  preview?: string;
  updatedAt?: string;
};
export type GLink = { source: string; target: string; kind: LinkKind; weight?: number; words?: string[] };
export type Graph = { nodes: GNode[]; links: GLink[]; total: number; limit: number };

type SimNode = GNode & { x: number; y: number; vx: number; vy: number; r: number; fixed: boolean };
type SimLink = { s: SimNode; t: SimNode; kind: LinkKind; weight: number };

export type Callbacks = {
  onHover: (id: string | null) => void;
  onSelect: (id: string | null) => void;
  onOpen: (noteId: string) => void;
};

/** Couleurs des notes colorées (versions vives des pastels de l'appli). */
export const NOTE_COLORS: Record<string, string> = {
  coral: "#e5553a", yellow: "#d9a400", green: "#2f9e5b", teal: "#1a9c8f",
  blue: "#3b78e7", purple: "#8458d6", pink: "#d6498a", gray: "#8a8790",
};
export const KIND_COLORS: Record<NodeKind, string> = { note: "#e5553a", folder: "#3b78e7", tag: "#2f9e5b" };
export const LINK_COLORS: Record<LinkKind, string> = { folder: "#3b78e7", tag: "#2f9e5b", title: "#e5553a", keyword: "#8458d6" };

export const nodeColor = (n: Pick<GNode, "kind" | "color">) =>
  n.kind === "note" && n.color ? NOTE_COLORS[n.color] ?? KIND_COLORS.note : KIND_COLORS[n.kind];

const radius = (degree: number) => Math.min(22, 6 + Math.sqrt(degree) * 2.2);

export class MapEngine {
  private ctx: CanvasRenderingContext2D;
  private all: SimNode[];
  private nodes: SimNode[] = [];
  private links: SimLink[] = [];
  private byId = new Map<string, SimNode>();
  private neighbors = new Map<string, Set<string>>();
  private filters: Record<LinkKind, boolean> = { folder: true, tag: true, title: true, keyword: true };

  // Vue : position écran = monde * scale + (ox, oy). cam = cible animée.
  private scale = 1;
  private ox = 0;
  private oy = 0;
  private cam: { scale: number; ox: number; oy: number } | null = null;
  private autoFit = true;

  private hover: SimNode | null = null;
  private selected: SimNode | null = null;
  private alpha = 1;
  private raf = 0;
  private dpr = 1;
  private w = 0;
  private h = 0;
  private colors = { text: "#1c1b22", muted: "#5c5d63", surface: "#fff", border: "#e6e4de", accent: "#c73e25", grid: "#e6e4de" };

  private drag:
    | { mode: "pan"; x: number; y: number; ox: number; oy: number; moved: boolean }
    | { mode: "node"; node: SimNode; x: number; y: number; moved: boolean }
    | null = null;
  private lastClick = { id: "", time: 0 };
  private ro: ResizeObserver;
  private cleanup: (() => void)[] = [];

  constructor(
    private canvas: HTMLCanvasElement,
    private wrap: HTMLElement,
    graph: Graph,
    private cb: Callbacks,
    private reduced: boolean,
  ) {
    this.ctx = canvas.getContext("2d")!;
    const n = graph.nodes.length;
    const spread = Math.sqrt(n) * 38;
    // Départ en spirale (pas de hasard : même carte à chaque ouverture)
    this.all = graph.nodes.map((g, i) => {
      const a = i * 2.399963;
      const d = spread * Math.sqrt((i + 0.5) / Math.max(1, n));
      return { ...g, x: Math.cos(a) * d, y: Math.sin(a) * d, vx: 0, vy: 0, r: radius(g.degree), fixed: false };
    });
    for (const s of this.all) this.byId.set(s.id, s);
    this.graphLinks = graph.links;
    this.readColors();
    this.rebuild();

    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(wrap);
    this.resize();
    this.bindEvents();
    // Changement de thème clair/sombre : on relit les couleurs.
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const onTheme = () => setTimeout(() => (this.readColors(), this.draw()), 0);
    mq.addEventListener("change", onTheme);
    const mo = new MutationObserver(onTheme);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme", "class"] });
    this.cleanup.push(() => mq.removeEventListener("change", onTheme), () => mo.disconnect());

    if (this.reduced || this.all.length > 1500) {
      while (this.alpha > 0.02) this.tick();
      this.fit(false);
      this.draw();
    } else this.kick();
  }

  private graphLinks: GLink[];

  // ---------- API ----------

  setFilters(f: Record<LinkKind, boolean>) {
    this.filters = { ...f };
    this.rebuild();
    this.alpha = Math.max(this.alpha, 0.5);
    this.kick();
  }

  select(id: string | null) {
    this.selected = id ? this.byId.get(id) ?? null : null;
    this.draw();
  }

  /** Centre la vue sur un nœud (animé) et le sélectionne. */
  focus(id: string) {
    const n = this.byId.get(id);
    if (!n) return;
    this.autoFit = false;
    this.selected = n;
    const scale = Math.max(this.scale, 1.4);
    this.moveCamera({ scale, ox: this.w / 2 - n.x * scale, oy: this.h / 2 - n.y * scale });
    this.cb.onSelect(id);
  }

  zoomBy(factor: number) {
    this.autoFit = false;
    const next = this.clampScale((this.cam?.scale ?? this.scale) * factor);
    const cx = this.w / 2;
    const cy = this.h / 2;
    const base = this.cam ?? { scale: this.scale, ox: this.ox, oy: this.oy };
    this.moveCamera({ scale: next, ox: cx - ((cx - base.ox) / base.scale) * next, oy: cy - ((cy - base.oy) / base.scale) * next });
  }

  fit(animated = true) {
    if (!this.nodes.length || !this.w) return;
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const n of this.nodes) {
      minX = Math.min(minX, n.x - n.r);
      minY = Math.min(minY, n.y - n.r);
      maxX = Math.max(maxX, n.x + n.r);
      maxY = Math.max(maxY, n.y + n.r + 16);
    }
    const scale = this.clampScale(Math.min(1.8, Math.min(this.w / (maxX - minX + 120), this.h / (maxY - minY + 140))));
    const target = { scale, ox: this.w / 2 - ((minX + maxX) / 2) * scale, oy: this.h / 2 - ((minY + maxY) / 2) * scale };
    if (animated) this.moveCamera(target);
    else Object.assign(this, target);
  }

  /** Recentre et rend la main à la disposition automatique (les nœuds déplacés à la main sont libérés). */
  reset() {
    for (const n of this.all) n.fixed = false;
    this.autoFit = true;
    this.alpha = 0.6;
    this.kick();
    this.fit(true);
  }

  destroy() {
    cancelAnimationFrame(this.raf);
    this.ro.disconnect();
    for (const c of this.cleanup) c();
  }

  // ---------- Données ----------

  private rebuild() {
    const active = this.graphLinks.filter((l) => this.filters[l.kind]);
    const used = new Set<string>();
    for (const l of active) {
      used.add(l.source);
      used.add(l.target);
    }
    // Les notes restent toujours visibles ; dossiers et tags seulement s'ils ont un lien affiché.
    this.nodes = this.all.filter((n) => n.kind === "note" || used.has(n.id));
    this.links = active
      .map((l) => ({ s: this.byId.get(l.source)!, t: this.byId.get(l.target)!, kind: l.kind, weight: l.weight ?? 1 }))
      .filter((l) => l.s && l.t);
    this.neighbors.clear();
    for (const l of this.links) {
      if (!this.neighbors.has(l.s.id)) this.neighbors.set(l.s.id, new Set());
      if (!this.neighbors.has(l.t.id)) this.neighbors.set(l.t.id, new Set());
      this.neighbors.get(l.s.id)!.add(l.t.id);
      this.neighbors.get(l.t.id)!.add(l.s.id);
    }
    if (this.selected && !this.nodes.includes(this.selected)) {
      this.selected = null;
      this.cb.onSelect(null);
    }
  }

  // ---------- Simulation ----------

  private tick() {
    const nodes = this.nodes;
    const k = this.alpha;
    for (let i = 0; i < nodes.length; i++) {
      const a = nodes[i];
      for (let j = i + 1; j < nodes.length; j++) {
        const b = nodes[j];
        let dx = a.x - b.x;
        let dy = a.y - b.y;
        let d2 = dx * dx + dy * dy;
        if (d2 === 0) {
          dx = (i % 3) - 1 || 0.5;
          dy = (j % 3) - 1 || 0.5;
          d2 = dx * dx + dy * dy;
        }
        if (d2 > 160_000) continue;
        const min = a.r + b.r + 10;
        const f = ((70 * k) / d2) * (d2 < min * min ? 3 : 1);
        a.vx += dx * f;
        a.vy += dy * f;
        b.vx -= dx * f;
        b.vy -= dy * f;
      }
    }
    for (const l of this.links) {
      const dx = l.t.x - l.s.x;
      const dy = l.t.y - l.s.y;
      const d = Math.sqrt(dx * dx + dy * dy) || 1;
      const rest = (l.kind === "keyword" ? 110 - Math.min(40, l.weight * 6) : 70) + l.s.r + l.t.r;
      const f = ((d - rest) / d) * 0.04 * k;
      l.s.vx += dx * f;
      l.s.vy += dy * f;
      l.t.vx -= dx * f;
      l.t.vy -= dy * f;
    }
    for (const n of nodes) {
      if (n.fixed || (this.drag?.mode === "node" && this.drag.node === n)) {
        n.vx = n.vy = 0;
        continue;
      }
      n.vx -= n.x * 0.006 * k;
      n.vy -= n.y * 0.006 * k;
      n.vx *= 0.55;
      n.vy *= 0.55;
      n.x += Math.max(-20, Math.min(20, n.vx * 14));
      n.y += Math.max(-20, Math.min(20, n.vy * 14));
    }
    this.alpha *= 0.982;
  }

  private kick() {
    if (this.raf) return;
    const loop = () => {
      this.raf = 0;
      const dragging = this.drag?.mode === "node" && this.drag.moved;
      if (this.alpha > 0.01 || dragging) {
        this.tick();
        if (this.autoFit && this.alpha > 0.25) this.fit(false);
      }
      if (this.cam) this.stepCamera();
      this.draw();
      if (this.alpha > 0.01 || dragging || this.cam) this.raf = requestAnimationFrame(loop);
    };
    this.raf = requestAnimationFrame(loop);
  }

  private moveCamera(target: { scale: number; ox: number; oy: number }) {
    if (this.reduced) {
      this.cam = null;
      Object.assign(this, target);
      this.draw();
      return;
    }
    this.cam = target;
    this.kick();
  }

  private stepCamera() {
    const c = this.cam!;
    const t = 0.2;
    this.scale += (c.scale - this.scale) * t;
    this.ox += (c.ox - this.ox) * t;
    this.oy += (c.oy - this.oy) * t;
    if (Math.abs(c.scale - this.scale) < 0.001 && Math.abs(c.ox - this.ox) < 0.5 && Math.abs(c.oy - this.oy) < 0.5) {
      Object.assign(this, c);
      this.cam = null;
    }
  }

  private clampScale(s: number) {
    return Math.min(5, Math.max(0.08, s));
  }

  // ---------- Rendu ----------

  private readColors() {
    const css = getComputedStyle(document.documentElement);
    const v = (name: string, fb: string) => css.getPropertyValue(name).trim() || fb;
    this.colors = {
      text: v("--text", "#1c1b22"),
      muted: v("--muted", "#5c5d63"),
      surface: v("--surface", "#fff"),
      border: v("--border", "#e6e4de"),
      accent: v("--accent", "#c73e25"),
      grid: v("--border", "#e6e4de"),
    };
  }

  private resize() {
    this.dpr = window.devicePixelRatio || 1;
    const prevW = this.w;
    const prevH = this.h;
    this.w = this.wrap.clientWidth;
    this.h = this.wrap.clientHeight;
    // Le panneau d'aperçu s'ouvre / se ferme : on garde le même point au centre de la vue.
    if (prevW && prevH) {
      this.ox += (this.w - prevW) / 2;
      this.oy += (this.h - prevH) / 2;
      if (this.cam) {
        this.cam.ox += (this.w - prevW) / 2;
        this.cam.oy += (this.h - prevH) / 2;
      }
    }
    this.canvas.width = Math.round(this.w * this.dpr);
    this.canvas.height = Math.round(this.h * this.dpr);
    this.canvas.style.width = `${this.w}px`;
    this.canvas.style.height = `${this.h}px`;
    if (this.autoFit) this.fit(false);
    this.draw();
  }

  private draw() {
    const { ctx, scale, colors } = this;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, this.w, this.h);

    // Grille de points discrète (suit le déplacement et le zoom)
    const step = 28 * scale;
    if (step > 10) {
      ctx.fillStyle = colors.grid;
      const x0 = ((this.ox % step) + step) % step;
      const y0 = ((this.oy % step) + step) % step;
      const dot = Math.max(1, Math.min(1.6, scale));
      for (let x = x0; x < this.w; x += step) for (let y = y0; y < this.h; y += step) ctx.fillRect(x, y, dot, dot);
    }

    ctx.translate(this.ox, this.oy);
    ctx.scale(scale, scale);
    const focusNode = this.hover ?? this.selected;
    const focus = focusNode ? this.neighbors.get(focusNode.id) ?? new Set<string>() : null;
    const lit = (n: SimNode) => !focus || n === focusNode || focus.has(n.id);

    // Liens
    ctx.lineCap = "round";
    for (const l of this.links) {
      const on = !focus || l.s === focusNode || l.t === focusNode;
      ctx.globalAlpha = on ? (focus ? 0.85 : 0.28) : 0.05;
      ctx.strokeStyle = LINK_COLORS[l.kind];
      const base = l.kind === "keyword" ? 0.8 + Math.log2(1 + l.weight) * 0.9 : 1.2;
      ctx.lineWidth = ((on && focus ? 1.6 : 1) * base) / Math.sqrt(scale);
      ctx.setLineDash(l.kind === "title" ? [6 / scale, 4 / scale] : []);
      ctx.beginPath();
      ctx.moveTo(l.s.x, l.s.y);
      ctx.lineTo(l.t.x, l.t.y);
      ctx.stroke();
    }
    ctx.setLineDash([]);

    // Nœuds
    for (const n of this.nodes) {
      const color = nodeColor(n);
      ctx.globalAlpha = lit(n) ? 1 : 0.12;
      if (n === this.selected) {
        ctx.beginPath();
        this.shape(n, n.r + 6 / scale);
        ctx.fillStyle = color;
        ctx.globalAlpha = 0.18;
        ctx.fill();
        ctx.globalAlpha = 1;
      }
      ctx.beginPath();
      this.shape(n, n.r);
      if (n.foreign) {
        ctx.fillStyle = colors.surface;
        ctx.fill();
        ctx.strokeStyle = color;
        ctx.lineWidth = 2.2;
        ctx.setLineDash([3, 2.5]);
        ctx.stroke();
        ctx.setLineDash([]);
      } else {
        ctx.fillStyle = color;
        ctx.fill();
        ctx.strokeStyle = colors.surface;
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
      if (n === focusNode || n === this.selected) {
        ctx.beginPath();
        this.shape(n, n.r + 2.5 / scale);
        ctx.strokeStyle = colors.text;
        ctx.lineWidth = 1.5 / scale;
        ctx.stroke();
      }
      if (n.fixed) {
        ctx.fillStyle = colors.surface;
        ctx.beginPath();
        ctx.arc(n.x, n.y, Math.max(1.5, n.r * 0.22), 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Étiquettes
    const fontPx = 12 / scale;
    ctx.font = `500 ${fontPx}px Inter Variable, system-ui, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    for (const n of this.nodes) {
      const important = n === focusNode || n === this.selected;
      const show = focus ? lit(n) : scale > 1.1 || n.r > 13 || this.nodes.length < 30;
      if (!show) continue;
      ctx.globalAlpha = important || !focus ? 1 : 0.9;
      const label = n.label.length > 34 ? `${n.label.slice(0, 32)}…` : n.label;
      const y = n.y + n.r + 4 / scale;
      ctx.lineWidth = 4 / scale;
      ctx.strokeStyle = colors.surface;
      ctx.lineJoin = "round";
      ctx.strokeText(label, n.x, y);
      ctx.fillStyle = important ? colors.text : colors.muted;
      ctx.fillText(label, n.x, y);
    }
    ctx.globalAlpha = 1;
  }

  private shape(n: SimNode, r: number) {
    const { ctx } = this;
    if (n.kind === "folder") ctx.roundRect(n.x - r, n.y - r, r * 2, r * 2, r * 0.35);
    else if (n.kind === "tag") {
      const d = r * 1.18;
      ctx.moveTo(n.x, n.y - d);
      ctx.lineTo(n.x + d, n.y);
      ctx.lineTo(n.x, n.y + d);
      ctx.lineTo(n.x - d, n.y);
      ctx.closePath();
    } else ctx.arc(n.x, n.y, r, 0, Math.PI * 2);
  }

  // ---------- Interactions ----------

  private toWorld(e: { clientX: number; clientY: number }) {
    const rect = this.canvas.getBoundingClientRect();
    return { x: (e.clientX - rect.left - this.ox) / this.scale, y: (e.clientY - rect.top - this.oy) / this.scale };
  }

  private pick(e: { clientX: number; clientY: number }): SimNode | null {
    const p = this.toWorld(e);
    let best: SimNode | null = null;
    let bestD = Infinity;
    for (const n of this.nodes) {
      const d = Math.hypot(n.x - p.x, n.y - p.y);
      if (d < n.r + 6 / this.scale && d < bestD) {
        best = n;
        bestD = d;
      }
    }
    return best;
  }

  private setHover(n: SimNode | null) {
    if (n === this.hover) return;
    this.hover = n;
    this.cb.onHover(n?.id ?? null);
    this.canvas.style.cursor = n ? "pointer" : "grab";
    this.draw();
  }

  private bindEvents() {
    const c = this.canvas;
    const down = (e: PointerEvent) => {
      if (e.button !== 0) return;
      c.setPointerCapture(e.pointerId);
      const n = this.pick(e);
      this.cam = null;
      this.drag = n
        ? { mode: "node", node: n, x: e.clientX, y: e.clientY, moved: false }
        : { mode: "pan", x: e.clientX, y: e.clientY, ox: this.ox, oy: this.oy, moved: false };
    };
    const move = (e: PointerEvent) => {
      const d = this.drag;
      if (!d) return this.setHover(this.pick(e));
      const dx = e.clientX - d.x;
      const dy = e.clientY - d.y;
      if (!d.moved && Math.abs(dx) + Math.abs(dy) < 4) return;
      if (!d.moved) {
        d.moved = true;
        this.autoFit = false;
        c.style.cursor = "grabbing";
      }
      if (d.mode === "pan") {
        this.ox = d.ox + dx;
        this.oy = d.oy + dy;
        this.draw();
      } else {
        // Glisser un nœud : il suit la souris, ses voisins suivent en douceur ; il reste où on le lâche.
        const p = this.toWorld(e);
        d.node.x = p.x;
        d.node.y = p.y;
        d.node.fixed = true;
        this.alpha = Math.max(this.alpha, 0.25);
        this.kick();
      }
    };
    const up = (e: PointerEvent) => {
      const d = this.drag;
      this.drag = null;
      if (c.hasPointerCapture(e.pointerId)) c.releasePointerCapture(e.pointerId);
      c.style.cursor = this.hover ? "pointer" : "grab";
      if (!d || d.moved) return;
      if (d.mode === "node") {
        const now = performance.now();
        const dbl = this.lastClick.id === d.node.id && now - this.lastClick.time < 350;
        this.lastClick = { id: d.node.id, time: now };
        if (dbl && d.node.kind === "note") return this.cb.onOpen(d.node.id.slice(2));
        this.selected = d.node;
        this.cb.onSelect(d.node.id);
      } else {
        this.selected = null;
        this.cb.onSelect(null);
      }
      this.draw();
    };
    const leave = () => {
      if (!this.drag) this.setHover(null);
    };
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      this.autoFit = false;
      this.cam = null;
      const rect = c.getBoundingClientRect();
      const mx = e.clientX - rect.left;
      const my = e.clientY - rect.top;
      const next = this.clampScale(this.scale * Math.exp(-e.deltaY * 0.0015));
      this.ox = mx - ((mx - this.ox) / this.scale) * next;
      this.oy = my - ((my - this.oy) / this.scale) * next;
      this.scale = next;
      this.draw();
    };
    c.addEventListener("pointerdown", down);
    c.addEventListener("pointermove", move);
    c.addEventListener("pointerup", up);
    c.addEventListener("pointercancel", up);
    c.addEventListener("pointerleave", leave);
    c.addEventListener("wheel", wheel, { passive: false });
    this.cleanup.push(() => {
      c.removeEventListener("pointerdown", down);
      c.removeEventListener("pointermove", move);
      c.removeEventListener("pointerup", up);
      c.removeEventListener("pointercancel", up);
      c.removeEventListener("pointerleave", leave);
      c.removeEventListener("wheel", wheel);
    });
  }
}
