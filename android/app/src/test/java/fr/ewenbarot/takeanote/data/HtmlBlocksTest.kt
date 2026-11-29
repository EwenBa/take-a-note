package fr.ewenbarot.takeanote.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class HtmlBlocksTest {
    private val web = """<p>Courses</p><ul data-type="taskList"><li data-type="taskItem" data-checked="false"><label><input type="checkbox"></label><div><p>Pain</p></div></li><li data-type="taskItem" data-checked="true"><label><input type="checkbox" checked="checked"></label><div><p>Lait</p></div></li></ul>"""

    @Test
    fun readsTasksFromWebEditor() {
        val tasks = HtmlBlocks.tasks(web)
        assertEquals(listOf("Pain", "Lait"), tasks.map { it.text })
        assertEquals(listOf(false, true), tasks.map { it.checked })
    }

    @Test
    fun togglesTask() {
        val toggled = HtmlBlocks.toggleTask(web, 0)
        assertEquals(listOf(true, true), HtmlBlocks.tasks(toggled).map { it.checked })
        assertTrue(toggled.contains("checked"))
    }

    @Test
    fun simpleNotesRoundTrip() {
        assertTrue(HtmlBlocks.isSimple(web))
        val blocks = HtmlBlocks.toBlocks(web)
        assertEquals(3, blocks.size)
        val back = HtmlBlocks.fromBlocks(blocks)
        assertEquals(HtmlBlocks.tasks(web), HtmlBlocks.tasks(back))
        assertEquals("Courses\n☐ Pain\n☑ Lait", HtmlBlocks.toText(back))
    }

    @Test
    fun richNotesAreNotEditedNatively() {
        assertFalse(HtmlBlocks.isSimple("<h1>Titre</h1><p>x</p>"))
        assertFalse(HtmlBlocks.isSimple("<p>du <strong>gras</strong></p>"))
        assertFalse(HtmlBlocks.isSimple("<p><img src=\"/api/files/1\"></p>"))
        assertTrue(HtmlBlocks.isSimple(""))
    }

    @Test
    fun escapesText() {
        val html = HtmlBlocks.fromBlocks(listOf(HtmlBlocks.Para("a < b & c")))
        assertEquals("<p>a &lt; b &amp; c</p>", html)
    }
}
