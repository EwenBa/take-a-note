package fr.ewenbarot.takeanote.widget

import android.appwidget.AppWidgetManager
import android.content.Context
import android.content.Intent
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.glance.GlanceId
import androidx.glance.GlanceModifier
import androidx.glance.action.ActionParameters
import androidx.glance.action.actionParametersOf
import androidx.glance.action.clickable
import androidx.glance.appwidget.CheckBox
import androidx.glance.appwidget.CheckboxDefaults
import androidx.glance.appwidget.GlanceAppWidget
import androidx.glance.appwidget.GlanceAppWidgetManager
import androidx.glance.appwidget.GlanceAppWidgetReceiver
import androidx.glance.appwidget.action.ActionCallback
import androidx.glance.appwidget.action.actionRunCallback
import androidx.glance.appwidget.action.actionStartActivity
import androidx.glance.appwidget.cornerRadius
import androidx.glance.appwidget.lazy.LazyColumn
import androidx.glance.appwidget.lazy.items
import androidx.glance.appwidget.provideContent
import androidx.glance.appwidget.updateAll
import androidx.glance.background
import androidx.glance.color.ColorProvider
import androidx.glance.layout.Alignment
import androidx.glance.layout.Box
import androidx.glance.layout.Column
import androidx.glance.layout.Row
import androidx.glance.layout.Spacer
import androidx.glance.layout.fillMaxSize
import androidx.glance.layout.fillMaxWidth
import androidx.glance.layout.height
import androidx.glance.layout.padding
import androidx.glance.layout.size
import androidx.glance.layout.width
import androidx.glance.text.FontWeight
import androidx.glance.text.Text
import androidx.glance.text.TextStyle
import fr.ewenbarot.takeanote.MainActivity
import fr.ewenbarot.takeanote.QuickNoteActivity
import fr.ewenbarot.takeanote.data.HtmlBlocks
import fr.ewenbarot.takeanote.data.Note
import fr.ewenbarot.takeanote.data.Repository
import fr.ewenbarot.takeanote.sync.SyncWorker

// ---------- Couleurs (clair / sombre, identité Signet corail) ----------

private object W {
    val surface = ColorProvider(day = Color(0xFFFFFFFF), night = Color(0xFF211F27))
    val soft = ColorProvider(day = Color(0xFFFCE6E0), night = Color(0xFF43271F))
    val row = ColorProvider(day = Color(0xFFF4F3EF), night = Color(0xFF2A2831))
    val text = ColorProvider(day = Color(0xFF1C1B22), night = Color(0xFFF2F0ED))
    val muted = ColorProvider(day = Color(0xFF5C5D63), night = Color(0xFFB3B1B9))
    val accent = ColorProvider(day = Color(0xFFC73E25), night = Color(0xFFC73E25))
    val accentText = ColorProvider(day = Color(0xFFA8331D), night = Color(0xFFFF9A83))
    val white = ColorProvider(day = Color.White, night = Color.White)
}

private fun openNote(context: Context, noteId: String) = actionStartActivity(
    Intent(context, MainActivity::class.java)
        .putExtra(MainActivity.EXTRA_NOTE, noteId)
        .setAction("open-$noteId")
        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP),
)

private fun openApp(context: Context) = actionStartActivity(
    Intent(context, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
)

@Composable
private fun Header(context: Context, title: String) {
    Row(
        modifier = GlanceModifier.fillMaxWidth().padding(bottom = 8.dp).clickable(openApp(context)),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Box(GlanceModifier.size(10.dp).cornerRadius(5.dp).background(W.accent)) {}
        Spacer(GlanceModifier.width(8.dp))
        Text(title, style = TextStyle(color = W.text, fontWeight = FontWeight.Bold, fontSize = 15.sp), maxLines = 1)
    }
}

@Composable
private fun NoteRow(context: Context, note: Note, highlight: Boolean) {
    Column(
        modifier = GlanceModifier.fillMaxWidth().padding(horizontal = 10.dp, vertical = 8.dp)
            .cornerRadius(10.dp).background(if (highlight) W.soft else W.row).clickable(openNote(context, note.id)),
    ) {
        Text(note.title.ifBlank { "Sans titre" }, style = TextStyle(color = W.text, fontWeight = FontWeight.Medium, fontSize = 14.sp), maxLines = 1)
        val preview = note.text.lineSequence().firstOrNull { it.isNotBlank() }
        if (preview != null) Text(preview, style = TextStyle(color = W.muted, fontSize = 12.sp), maxLines = 1)
    }
}

@Composable
private fun Empty(text: String) {
    Text(text, style = TextStyle(color = W.muted, fontSize = 13.sp))
}

private val baseModifier = GlanceModifier.fillMaxSize().background(W.surface).cornerRadius(22.dp).padding(14.dp)

// ---------- 1. Notes épinglées ----------

class PinnedWidget : GlanceAppWidget() {
    override suspend fun provideGlance(context: Context, id: GlanceId) {
        val repo = Repository.get(context)
        provideContent {
            val data by repo.data.collectAsState()
            val pinned = data.notes.filter { it.pinned }
            Column(baseModifier) {
                Header(context, "Épinglées")
                if (pinned.isEmpty()) Empty(if (repo.token == null) "Connecte-toi dans l'appli" else "Aucune note épinglée")
                LazyColumn {
                    items(pinned, itemId = { it.id.hashCode().toLong() }) { note ->
                        Column {
                            NoteRow(context, note, highlight = false)
                            Spacer(GlanceModifier.height(6.dp))
                        }
                    }
                }
            }
        }
    }
}

/** Récepteur commun : à chaque rafraîchissement demandé par Android, on lance aussi une synchro. */
abstract class SyncingReceiver : GlanceAppWidgetReceiver() {
    override fun onUpdate(context: Context, appWidgetManager: AppWidgetManager, appWidgetIds: IntArray) {
        super.onUpdate(context, appWidgetManager, appWidgetIds)
        if (Repository.get(context).token != null) SyncWorker.syncNow(context)
    }
}

class PinnedWidgetReceiver : SyncingReceiver() {
    override val glanceAppWidget: GlanceAppWidget = PinnedWidget()
}

// ---------- 2. Une note / checklist (cases cochables depuis l'écran d'accueil) ----------

val NOTE_KEY = ActionParameters.Key<String>("noteId")
val INDEX_KEY = ActionParameters.Key<Int>("index")

class ToggleTaskAction : ActionCallback {
    override suspend fun onAction(context: Context, glanceId: GlanceId, parameters: ActionParameters) {
        val noteId = parameters[NOTE_KEY] ?: return
        val index = parameters[INDEX_KEY] ?: return
        Repository.get(context).toggleTask(noteId, index)
    }
}

class NoteWidget : GlanceAppWidget() {
    override suspend fun provideGlance(context: Context, id: GlanceId) {
        val repo = Repository.get(context)
        val appWidgetId = GlanceAppWidgetManager(context).getAppWidgetId(id)
        provideContent {
            val data by repo.data.collectAsState()
            val target = repo.widgetTarget(appWidgetId)?.removePrefix("note:")
            val note = target?.let { t -> data.notes.firstOrNull { it.id == repo.resolveId(t) } }
            if (note == null) {
                Column(baseModifier.clickable(openApp(context))) {
                    Header(context, "Note")
                    Empty(if (target == null) "Touche et maintiens le widget pour choisir une note" else "Note introuvable (supprimée ?)")
                }
                return@provideContent
            }
            NoteContent(context, note)
        }
    }
}

/** Contenu commun aux widgets « Note / checklist » et « Dernière note » : toute la note, cases cochables. */
@Composable
private fun NoteContent(context: Context, note: Note, label: String? = null) {
    // Toucher n'importe où ouvre la note ; seules les cases se cochent directement.
    val open = openNote(context, note.id)
    val blocks = HtmlBlocks.display(note.html)
    Column(baseModifier.clickable(open)) {
        if (label != null) {
            Text(label, style = TextStyle(color = W.accentText, fontWeight = FontWeight.Medium, fontSize = 11.sp),
                modifier = GlanceModifier.padding(bottom = 2.dp).clickable(open))
        }
        Row(GlanceModifier.fillMaxWidth().padding(bottom = 6.dp).clickable(open), verticalAlignment = Alignment.CenterVertically) {
            if (note.pinned) {
                Box(GlanceModifier.size(8.dp).cornerRadius(4.dp).background(W.accent)) {}
                Spacer(GlanceModifier.width(6.dp))
            }
            Text(note.title.ifBlank { "Sans titre" }, style = TextStyle(color = W.text, fontWeight = FontWeight.Bold, fontSize = 15.sp), maxLines = 2)
        }
        if (blocks.isEmpty()) {
            Text("Note vide", style = TextStyle(color = W.muted, fontSize = 13.sp), modifier = GlanceModifier.clickable(open))
        }
        LazyColumn(GlanceModifier.fillMaxSize()) {
            items(blocks.size) { i ->
                when (val b = blocks[i]) {
                    is HtmlBlocks.VTask -> CheckBox(
                        checked = b.checked,
                        onCheckedChange = if (note.canEdit) actionRunCallback<ToggleTaskAction>(actionParametersOf(NOTE_KEY to note.id, INDEX_KEY to b.index)) else open,
                        text = b.text,
                        style = TextStyle(color = if (b.checked) W.muted else W.text, fontSize = 14.sp),
                        colors = CheckboxDefaults.colors(checkedColor = W.accent, uncheckedColor = W.muted),
                        maxLines = 3,
                    )
                    is HtmlBlocks.VHeading -> Text(b.text, style = TextStyle(color = W.text, fontWeight = FontWeight.Bold, fontSize = 14.sp),
                        modifier = GlanceModifier.fillMaxWidth().padding(top = 6.dp, bottom = 2.dp).clickable(open))
                    is HtmlBlocks.VText -> Text(b.text, style = TextStyle(color = W.text, fontSize = 13.sp),
                        modifier = GlanceModifier.fillMaxWidth().padding(vertical = 2.dp).clickable(open))
                    is HtmlBlocks.VBullet -> Text(b.text, style = TextStyle(color = W.text, fontSize = 13.sp),
                        modifier = GlanceModifier.fillMaxWidth().padding(vertical = 1.dp).clickable(open))
                    HtmlBlocks.VImage -> Text("Image", style = TextStyle(color = W.muted, fontSize = 12.sp),
                        modifier = GlanceModifier.fillMaxWidth().padding(vertical = 2.dp).clickable(open))
                }
            }
        }
    }
}

class NoteWidgetReceiver : SyncingReceiver() {
    override val glanceAppWidget: GlanceAppWidget = NoteWidget()
}

// ---------- 2 bis. Dernière note (v0.2) ----------

/** Ma dernière note modifiée (web ou téléphone), affichée comme le widget Note. Si elle est supprimée, la précédente. */
class LastNoteWidget : GlanceAppWidget() {
    override suspend fun provideGlance(context: Context, id: GlanceId) {
        val repo = Repository.get(context)
        provideContent {
            val data by repo.data.collectAsState()
            val note = remember(data) { repo.lastNote() }
            if (note == null) {
                Column(baseModifier.clickable(openApp(context))) {
                    Header(context, "Dernière note")
                    Empty(if (repo.token == null) "Connecte-toi dans l'appli" else "Aucune note pour l'instant")
                }
                return@provideContent
            }
            NoteContent(context, note, label = "Dernière note")
        }
    }
}

class LastNoteWidgetReceiver : SyncingReceiver() {
    override val glanceAppWidget: GlanceAppWidget = LastNoteWidget()
}

// ---------- 3. Un dossier ----------

class FolderWidget : GlanceAppWidget() {
    override suspend fun provideGlance(context: Context, id: GlanceId) {
        val repo = Repository.get(context)
        val appWidgetId = GlanceAppWidgetManager(context).getAppWidgetId(id)
        provideContent {
            val data by repo.data.collectAsState()
            val folderId = repo.widgetTarget(appWidgetId)?.removePrefix("folder:")
            val folder = data.folders.firstOrNull { it.id == folderId }
            val notes = data.notes.filter { it.folderId == folderId }
            Column(baseModifier) {
                Header(context, folder?.name ?: "Dossier")
                if (folder == null) Empty("Touche et maintiens le widget pour choisir un dossier")
                else if (notes.isEmpty()) Empty("Dossier vide")
                LazyColumn {
                    items(notes, itemId = { it.id.hashCode().toLong() }) { note ->
                        Column {
                            NoteRow(context, note, highlight = note.pinned)
                            Spacer(GlanceModifier.height(6.dp))
                        }
                    }
                }
            }
        }
    }
}

class FolderWidgetReceiver : SyncingReceiver() {
    override val glanceAppWidget: GlanceAppWidget = FolderWidget()
}

// ---------- 4. Note rapide ----------

class QuickWidget : GlanceAppWidget() {
    override suspend fun provideGlance(context: Context, id: GlanceId) {
        provideContent {
            Row(
                modifier = GlanceModifier.fillMaxSize().cornerRadius(22.dp).background(W.accent).padding(horizontal = 14.dp)
                    .clickable(actionStartActivity(Intent(context, QuickNoteActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))),
                verticalAlignment = Alignment.CenterVertically,
                horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                Box(GlanceModifier.size(30.dp).cornerRadius(15.dp).background(W.white), contentAlignment = Alignment.Center) {
                    Text("+", style = TextStyle(color = W.accent, fontWeight = FontWeight.Bold, fontSize = 20.sp))
                }
                Spacer(GlanceModifier.width(10.dp))
                Text("Note rapide", style = TextStyle(color = W.white, fontWeight = FontWeight.Bold, fontSize = 15.sp))
            }
        }
    }
}

class QuickWidgetReceiver : GlanceAppWidgetReceiver() {
    override val glanceAppWidget: GlanceAppWidget = QuickWidget()
}

/** Rafraîchit tous les widgets (appelé après chaque synchro ou modification locale : affichage immédiat). */
object WidgetUpdater {
    suspend fun updateAll(context: Context) {
        runCatching {
            PinnedWidget().updateAll(context)
            NoteWidget().updateAll(context)
            LastNoteWidget().updateAll(context)
            FolderWidget().updateAll(context)
        }
    }
}
