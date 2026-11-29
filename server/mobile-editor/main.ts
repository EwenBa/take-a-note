/**
 * Éditeur de notes embarqué dans l'appli Android (WebView), hors-ligne.
 * Même éditeur que le web (TipTap) → même HTML, mêmes checklists, mêmes images.
 *
 * Pont Android → JS : window.TAN.init / insertFile / setLink / setEditable
 * Pont JS → Android : window.AndroidBridge.onReady / onChange / requestFile / requestLink / openLink
 */
import { Editor } from "@tiptap/core";
import Image from "@tiptap/extension-image";
import { Placeholder } from "@tiptap/extension-placeholder";
import { TaskItem } from "@tiptap/extension-task-item";
import { TaskList } from "@tiptap/extension-task-list";
import StarterKit from "@tiptap/starter-kit";

type Bridge = {
  onReady(): void;
  onChange(html: string): void;
  requestFile(): void;
  requestLink(current: string): void;
  openLink(url: string): void;
};

declare global {
  interface Window {
    AndroidBridge?: Bridge;
    TAN: {
      init(opts: { html: string; editable: boolean; dark: boolean }): void;
      insertFile(url: string, name: string, isImage: boolean): void;
      setLink(url: string): void;
      setEditable(editable: boolean): void;
      focusEnd(): void;
    };
  }
}

const bridge: Bridge = window.AndroidBridge ?? {
  onReady: () => {},
  onChange: () => {},
  requestFile: () => {},
  requestLink: () => {},
  openLink: (u) => window.open(u, "_blank"),
};

let editor: Editor | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;

const ICONS: Record<string, string> = {
  bold: "M7 4h6a4 4 0 0 1 0 8H7zM7 12h7a4 4 0 0 1 0 8H7z",
  italic: "M11 4h8M5 20h8M15 4L9 20",
  h1: "M4 5v14M12 5v14M4 12h8M17 9l3-2v12",
  h2: "M4 5v14M12 5v14M4 12h8M16 9a2.5 2.5 0 0 1 5 1c0 3-5 5-5 9h5",
  checklist: "M4 6l2 2 3-3M4 13l2 2 3-3M12 7h8M12 14h8M12 20h8M4 20h3",
  list: "M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01",
  ordered: "M10 6h10M10 12h10M10 18h10M4 4h1v4M4 10.5a1.5 1.5 0 0 1 2.5.5L4 14h2.5",
  quote: "M6 17h3l2-4V7H5v6h3zM14 17h3l2-4V7h-6v6h3z",
  code: "M8 8l-4 4 4 4M16 8l4 4-4 4M14 4l-4 16",
  link: "M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1",
  attach: "M21 11l-8.5 8.5a5 5 0 0 1-7-7L14 4a3.5 3.5 0 0 1 5 5l-8.5 8.5a2 2 0 0 1-3-3L15 7",
  undo: "M9 14L4 9l5-5M4 9h11a5 5 0 0 1 0 10h-3",
  redo: "M15 14l5-5-5-5M20 9H9a5 5 0 0 0 0 10h3",
  open: "M14 4h6v6M20 4l-9 9M18 14v6H4V6h6",
};

function svg(name: string): string {
  return `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="${ICONS[name]}"/></svg>`;
}

type Tool = { id: string; label: string; run: (e: Editor) => void; active?: (e: Editor) => boolean };

const TOOLS: Tool[] = [
  { id: "checklist", label: "Checklist", run: (e) => e.chain().focus().toggleTaskList().run(), active: (e) => e.isActive("taskList") },
  { id: "bold", label: "Gras", run: (e) => e.chain().focus().toggleBold().run(), active: (e) => e.isActive("bold") },
  { id: "italic", label: "Italique", run: (e) => e.chain().focus().toggleItalic().run(), active: (e) => e.isActive("italic") },
  { id: "h1", label: "Titre 1", run: (e) => e.chain().focus().toggleHeading({ level: 1 }).run(), active: (e) => e.isActive("heading", { level: 1 }) },
  { id: "h2", label: "Titre 2", run: (e) => e.chain().focus().toggleHeading({ level: 2 }).run(), active: (e) => e.isActive("heading", { level: 2 }) },
  { id: "list", label: "Liste", run: (e) => e.chain().focus().toggleBulletList().run(), active: (e) => e.isActive("bulletList") },
  { id: "ordered", label: "Liste numérotée", run: (e) => e.chain().focus().toggleOrderedList().run(), active: (e) => e.isActive("orderedList") },
  { id: "quote", label: "Citation", run: (e) => e.chain().focus().toggleBlockquote().run(), active: (e) => e.isActive("blockquote") },
  { id: "code", label: "Code", run: (e) => e.chain().focus().toggleCodeBlock().run(), active: (e) => e.isActive("codeBlock") },
  { id: "link", label: "Lien", run: (e) => bridge.requestLink((e.getAttributes("link").href as string) ?? ""), active: (e) => e.isActive("link") },
  { id: "attach", label: "Image ou fichier", run: () => bridge.requestFile() },
  { id: "undo", label: "Annuler", run: (e) => e.chain().focus().undo().run() },
  { id: "redo", label: "Rétablir", run: (e) => e.chain().focus().redo().run() },
];

function buildToolbar(bar: HTMLElement) {
  bar.innerHTML = "";
  for (const t of TOOLS) {
    const b = document.createElement("button");
    b.type = "button";
    b.dataset.tool = t.id;
    b.setAttribute("aria-label", t.label);
    b.innerHTML = svg(t.id);
    // mousedown + preventDefault : le clavier reste ouvert et la sélection est gardée.
    b.addEventListener("mousedown", (ev) => ev.preventDefault());
    b.addEventListener("click", () => editor && t.run(editor));
    bar.appendChild(b);
  }
  const open = document.createElement("button");
  open.type = "button";
  open.id = "open-link";
  open.className = "pill";
  open.innerHTML = `${svg("open")}<span id="open-label">Ouvrir</span>`;
  open.addEventListener("mousedown", (ev) => ev.preventDefault());
  open.addEventListener("click", () => {
    const href = editor?.getAttributes("link").href as string | undefined;
    if (href) bridge.openLink(href);
  });
  bar.prepend(open);
}

/** Destination courte du lien : « example.org/page ». */
function linkPreview(href: string): string {
  if (href.startsWith("/api/files/")) return "pièce jointe";
  try {
    const u = new URL(href, "http://local");
    const full = u.hostname.replace(/^www\./, "") + (u.pathname + u.search).replace(/\/$/, "");
    return full.length > 30 ? `${full.slice(0, 28)}…` : full;
  } catch {
    return href.slice(0, 30);
  }
}

function refreshToolbar() {
  if (!editor) return;
  for (const t of TOOLS) {
    const b = document.querySelector<HTMLButtonElement>(`[data-tool="${t.id}"]`);
    b?.classList.toggle("on", !!t.active?.(editor));
  }
  const open = document.getElementById("open-link");
  if (open) {
    const show = editor.isActive("link");
    if (show && open.style.display !== "inline-flex") document.getElementById("toolbar")?.scrollTo({ left: 0 });
    open.style.display = show ? "inline-flex" : "none";
    const label = document.getElementById("open-label");
    if (show && label) label.textContent = linkPreview((editor.getAttributes("link").href as string) ?? "");
  }
}

window.TAN = {
  init({ html, editable, dark }) {
    document.documentElement.classList.toggle("dark", dark);
    const bar = document.getElementById("toolbar")!;
    buildToolbar(bar);
    bar.style.display = editable ? "flex" : "none";
    editor?.destroy();
    editor = new Editor({
      element: document.getElementById("editor")!,
      editable,
      content: html || "",
      extensions: [
        StarterKit.configure({ link: { openOnClick: false, autolink: true } }),
        TaskList,
        TaskItem.configure({ nested: true }),
        Image,
        Placeholder.configure({ placeholder: "Écris ta note…" }),
      ],
      editorProps: {
        attributes: { class: "prose" },
        // Lecture seule : toucher un lien l'ouvre.
        handleClick: (view, _pos, event) => {
          const href = (event.target as HTMLElement | null)?.closest("a")?.getAttribute("href");
          if (!href || view.editable) return false;
          bridge.openLink(href);
          return true;
        },
      },
      onUpdate: ({ editor: e }) => {
        if (timer) clearTimeout(timer);
        timer = setTimeout(() => bridge.onChange(e.getHTML()), 300);
      },
      onTransaction: refreshToolbar,
    });
    refreshToolbar();
  },
  insertFile(url, name, isImage) {
    if (!editor) return;
    if (isImage) editor.chain().focus().setImage({ src: url }).run();
    else editor.chain().focus().insertContent(`<p><a href="${url}">${name.replace(/</g, "&lt;")}</a></p>`).run();
  },
  setLink(url) {
    if (!editor) return;
    if (!url) editor.chain().focus().extendMarkRange("link").unsetLink().run();
    else if (editor.state.selection.empty && !editor.isActive("link")) {
      editor.chain().focus().insertContent(`<a href="${url}">${url}</a> `).run();
    } else editor.chain().focus().extendMarkRange("link").setLink({ href: url }).run();
  },
  setEditable(editable) {
    editor?.setEditable(editable);
    const bar = document.getElementById("toolbar");
    if (bar) bar.style.display = editable ? "flex" : "none";
  },
  focusEnd() {
    editor?.chain().focus("end").run();
  },
};

// Toucher la zone vide sous le texte place le curseur à la fin (comme une feuille).
document.addEventListener("click", (ev) => {
  if ((ev.target as HTMLElement).id === "page" && editor?.isEditable) editor.chain().focus("end").run();
});

bridge.onReady();
