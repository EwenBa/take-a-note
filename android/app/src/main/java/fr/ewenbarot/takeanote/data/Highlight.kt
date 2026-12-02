package fr.ewenbarot.takeanote.data

import java.text.Normalizer

/**
 * Recherche dans la liste des notes (v0.2) : sans tenir compte des accents ni de la casse,
 * et repérage des passages trouvés pour les surligner dans les cartes.
 */
object Highlight {
    private val marks = Regex("\\p{M}+")

    /** Texte replié (minuscules, sans accents) + position d'origine de chaque caractère replié. */
    private fun fold(text: String): Pair<String, IntArray> {
        val sb = StringBuilder()
        val map = ArrayList<Int>(text.length)
        for (i in text.indices) {
            val f = Normalizer.normalize(text[i].toString(), Normalizer.Form.NFD).replace(marks, "").lowercase()
            for (c in f) {
                sb.append(c)
                map.add(i)
            }
        }
        return sb.toString() to map.toIntArray()
    }

    fun foldQuery(query: String): String = fold(query.trim()).first

    fun matches(text: String, query: String): Boolean {
        val q = foldQuery(query)
        return q.isEmpty() || fold(text).first.contains(q)
    }

    /** Plages (dans le texte d'origine) où la recherche apparaît. */
    fun ranges(text: String, query: String): List<IntRange> {
        val q = foldQuery(query)
        if (q.isEmpty() || text.isEmpty()) return emptyList()
        val (folded, map) = fold(text)
        val out = mutableListOf<IntRange>()
        var from = 0
        while (true) {
            val at = folded.indexOf(q, from)
            if (at < 0) break
            out += map[at]..map[at + q.length - 1]
            from = at + q.length
        }
        return out
    }

    /** Aperçu : le début du texte, ou un extrait autour de la première occurrence si elle est loin. */
    fun preview(text: String, query: String, max: Int = 300): String {
        val first = ranges(text, query).firstOrNull()?.first ?: return text.take(max)
        if (first < max - 60) return text.take(max)
        val start = maxOf(0, first - 60)
        return "…" + text.substring(start, minOf(text.length, start + max))
    }
}
