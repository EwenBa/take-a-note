package fr.ewenbarot.takeanote.data

import org.jsoup.Jsoup
import org.jsoup.nodes.Document
import org.jsoup.nodes.Element
import org.jsoup.nodes.Entities

/**
 * Lecture / écriture du HTML produit par l'éditeur web (TipTap).
 * L'appli édite nativement les notes « simples » (paragraphes + checklists) ;
 * les autres (titres, images, code…) restent éditables sur le web, mais leurs cases se cochent partout.
 */
object HtmlBlocks {
    sealed interface Block {
        val text: String
    }
    data class Para(override val text: String) : Block
    data class Task(override val text: String, val checked: Boolean) : Block

    data class TaskRef(val index: Int, val text: String, val checked: Boolean)

    private fun parse(html: String): Document = Jsoup.parseBodyFragment(html).also {
        it.outputSettings().prettyPrint(false).escapeMode(Entities.EscapeMode.xhtml)
    }

    private fun taskItems(doc: Document) = doc.select("li[data-type=taskItem], ul[data-type=taskList] > li")

    fun tasks(html: String): List<TaskRef> = taskItems(parse(html)).mapIndexed { i, li ->
        TaskRef(i, itemText(li), li.attr("data-checked") == "true")
    }

    private fun itemText(li: Element): String {
        val div = li.children().firstOrNull { it.tagName() == "div" }
        return (div ?: li).text().trim()
    }

    /** Coche / décoche la n-ième case de la note (fonctionne pour toutes les notes). */
    fun toggleTask(html: String, index: Int): String {
        val doc = parse(html)
        val li = taskItems(doc).getOrNull(index) ?: return html
        val checked = li.attr("data-checked") != "true"
        li.attr("data-checked", if (checked) "true" else "false")
        li.selectFirst("input[type=checkbox]")?.let { if (checked) it.attr("checked", "checked") else it.removeAttr("checked") }
        return doc.body().html()
    }

    /** Vrai si la note ne contient que des paragraphes de texte simple et des checklists. */
    fun isSimple(html: String): Boolean {
        if (html.isBlank()) return true
        val body = parse(html).body()
        for (el in body.children()) {
            when {
                el.tagName() == "p" -> if (el.children().any { it.tagName() != "br" }) return false
                el.tagName() == "ul" && el.attr("data-type") == "taskList" -> {
                    for (li in el.children()) {
                        val div = li.children().firstOrNull { it.tagName() == "div" } ?: return false
                        if (div.children().size > 1) return false
                        val p = div.children().firstOrNull() ?: continue
                        if (p.tagName() != "p" || p.children().any { it.tagName() != "br" }) return false
                    }
                }
                else -> return false
            }
        }
        return true
    }

    fun toBlocks(html: String): List<Block> {
        if (html.isBlank()) return listOf(Para(""))
        val out = mutableListOf<Block>()
        for (el in parse(html).body().children()) {
            if (el.tagName() == "ul") {
                for (li in el.children()) out += Task(itemText(li), li.attr("data-checked") == "true")
            } else {
                out += Para(el.wholeText().trim())
            }
        }
        return out.ifEmpty { listOf(Para("")) }
    }

    fun fromBlocks(blocks: List<Block>): String {
        val sb = StringBuilder()
        var inList = false
        for (b in blocks) {
            when (b) {
                is Task -> {
                    if (!inList) { sb.append("<ul data-type=\"taskList\">"); inList = true }
                    val c = if (b.checked) "true" else "false"
                    val input = if (b.checked) "<input type=\"checkbox\" checked=\"checked\" />" else "<input type=\"checkbox\" />"
                    sb.append("<li data-type=\"taskItem\" data-checked=\"$c\"><label>$input</label><div><p>${escape(b.text)}</p></div></li>")
                }
                is Para -> {
                    if (inList) { sb.append("</ul>"); inList = false }
                    sb.append("<p>${escape(b.text)}</p>")
                }
            }
        }
        if (inList) sb.append("</ul>")
        return sb.toString()
    }

    /** Bloc affichable dans un widget, dans l'ordre de la note. */
    sealed interface View
    data class VHeading(val text: String) : View
    data class VText(val text: String) : View
    data class VBullet(val text: String) : View
    data class VTask(val index: Int, val text: String, val checked: Boolean) : View
    data object VImage : View

    /** Toute la note, bloc par bloc (titres, paragraphes, listes, cases, images). */
    fun display(html: String): List<View> {
        if (html.isBlank()) return emptyList()
        val out = mutableListOf<View>()
        var taskIndex = 0
        fun walk(el: Element) {
            when (el.tagName()) {
                "h1", "h2", "h3" -> el.text().trim().takeIf { it.isNotEmpty() }?.let { out += VHeading(it) }
                "p", "blockquote", "pre" -> {
                    if (el.selectFirst("img") != null) out += VImage
                    el.wholeText().trim().takeIf { it.isNotEmpty() }?.let { out += VText(it) }
                }
                "img" -> out += VImage
                "ul", "ol" -> {
                    if (el.attr("data-type") == "taskList") {
                        for (li in el.children()) {
                            out += VTask(taskIndex++, itemText(li), li.attr("data-checked") == "true")
                            // Sous-listes éventuelles dans la case
                            li.children().firstOrNull { it.tagName() == "div" }?.children()?.filter { it.tagName() == "ul" }?.forEach { walk(it) }
                        }
                    } else {
                        el.children().forEachIndexed { i, li ->
                            val prefix = if (el.tagName() == "ol") "${i + 1}. " else "• "
                            out += VBullet(prefix + li.ownText().ifBlank { li.children().firstOrNull()?.text() ?: "" }.trim())
                        }
                    }
                }
                "hr" -> {}
                else -> el.text().trim().takeIf { it.isNotEmpty() }?.let { out += VText(it) }
            }
        }
        parse(html).body().children().forEach { walk(it) }
        return out
    }

    /** Texte brut (aperçus, widgets) — même rendu que le serveur : ☐ / ☑ devant les cases. */
    fun toText(html: String): String {
        if (html.isBlank()) return ""
        val doc = parse(html)
        val lines = mutableListOf<String>()
        for (el in doc.body().children()) {
            if (el.tagName() == "ul" && el.attr("data-type") == "taskList") {
                for (li in el.children()) lines += (if (li.attr("data-checked") == "true") "☑ " else "☐ ") + itemText(li)
            } else if (el.tagName() == "ul" || el.tagName() == "ol") {
                for (li in el.children()) lines += "• " + li.text()
            } else {
                val t = el.wholeText().trim()
                if (t.isNotEmpty()) lines += t
            }
        }
        return lines.joinToString("\n")
    }

    private fun escape(s: String) = s.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")
}
