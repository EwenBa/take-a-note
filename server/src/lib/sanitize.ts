import sanitizeHtml from "sanitize-html";

/**
 * Le contenu des notes vient du navigateur ou de l'appli : on ne garde que ce que l'éditeur sait produire
 * (évite qu'une note partagée injecte du script chez un proche).
 */
export function sanitizeNoteHtml(html: string): string {
  return sanitizeHtml(html, {
    allowedTags: [
      "p", "br", "h1", "h2", "h3", "strong", "b", "em", "i", "u", "s", "code", "pre", "blockquote",
      "ul", "ol", "li", "hr", "a", "img", "label", "input", "div", "span", "mark",
    ],
    allowedAttributes: {
      a: ["href", "target", "rel"],
      img: ["src", "alt", "title", "width", "height"],
      ul: ["data-type"],
      li: ["data-type", "data-checked"],
      input: ["type", "checked", "disabled"],
      div: ["data-type"],
      label: [],
      span: [],
      pre: [],
      code: ["class"],
    },
    allowedSchemes: ["http", "https", "mailto"],
    allowedSchemesByTag: { img: ["http", "https"] },
    allowProtocolRelative: false,
    // Les images et pièces jointes sont servies par /api/files/<id> (chemin relatif autorisé).
    allowedSchemesAppliedToAttributes: ["href", "src"],
    transformTags: {
      a: sanitizeHtml.simpleTransform("a", { rel: "noopener noreferrer", target: "_blank" }),
      input: (tagName, attribs) =>
        attribs.type === "checkbox"
          ? { tagName, attribs: { type: "checkbox", ...(attribs.checked !== undefined ? { checked: "checked" } : {}) } }
          : { tagName: "span", attribs: {} },
    },
  });
}

/** Texte brut (recherche plein texte, aperçus, widgets). */
export function htmlToText(html: string): string {
  const marked = html
    .replace(/<li[^>]*data-checked="true"[^>]*>/gi, "$&☑ ")
    .replace(/<li[^>]*data-checked="false"[^>]*>/gi, "$&☐ ")
    .replace(/<\/(p|h[1-6]|li|div|blockquote|pre)>|<br\s*\/?>/gi, "\n");
  return sanitizeHtml(marked, {
    allowedTags: [],
    allowedAttributes: {},
  })
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/(☐|☑) \n+/g, "$1 ")
    .replace(/[ \t]*\n[\s]*\n+/g, "\n")
    .trim();
}

export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
