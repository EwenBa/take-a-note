package fr.ewenbarot.takeanote.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class HighlightTest {
    @Test
    fun ignoresAccentsAndCase() {
        val text = "Le Pâté et la pate"
        val r = Highlight.ranges(text, "PATE")
        assertEquals(listOf("Pâté", "pate"), r.map { text.substring(it) })
        assertTrue(Highlight.matches(text, "pâte"))
    }

    @Test
    fun previewAroundFarMatch() {
        val text = "a ".repeat(300) + "cible"
        assertTrue(Highlight.preview(text, "cible", 100).contains("cible"))
    }
}
