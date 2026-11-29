package fr.ewenbarot.takeanote.widget

import android.appwidget.AppWidgetManager
import android.content.Intent
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.glance.appwidget.GlanceAppWidgetManager
import androidx.lifecycle.lifecycleScope
import fr.ewenbarot.takeanote.data.Repository
import fr.ewenbarot.takeanote.ui.TakeANoteTheme
import kotlinx.coroutines.launch

/** Choix de la note (widget « Note / checklist ») ou du dossier (widget « Dossier »). */
class WidgetConfigActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val appWidgetId = intent?.extras?.getInt(AppWidgetManager.EXTRA_APPWIDGET_ID, AppWidgetManager.INVALID_APPWIDGET_ID)
            ?: AppWidgetManager.INVALID_APPWIDGET_ID
        setResult(RESULT_CANCELED, Intent().putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, appWidgetId))
        if (appWidgetId == AppWidgetManager.INVALID_APPWIDGET_ID) return finish()

        val provider = AppWidgetManager.getInstance(this).getAppWidgetInfo(appWidgetId)?.provider?.className ?: ""
        val isFolder = provider.endsWith("FolderWidgetReceiver")
        val repo = Repository.get(this)
        lifecycleScope.launch { repo.sync() }

        fun choose(target: String) {
            repo.setWidgetTarget(appWidgetId, target)
            lifecycleScope.launch {
                val manager = GlanceAppWidgetManager(this@WidgetConfigActivity)
                val glanceId = manager.getGlanceIdBy(appWidgetId)
                if (isFolder) FolderWidget().update(this@WidgetConfigActivity, glanceId)
                else NoteWidget().update(this@WidgetConfigActivity, glanceId)
                setResult(RESULT_OK, Intent().putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, appWidgetId))
                finish()
            }
        }

        setContent {
            TakeANoteTheme(repo.theme) {
                val data by repo.data.collectAsState()
                Scaffold { padding ->
                    Column(Modifier.fillMaxSize().padding(padding).padding(16.dp)) {
                        Text(if (isFolder) "Quel dossier afficher ?" else "Quelle note afficher ?", style = MaterialTheme.typography.titleLarge)
                        if (repo.token == null) Text("Connecte-toi d'abord dans l'appli Take a NOTE.", Modifier.padding(top = 12.dp))
                        LazyColumn(Modifier.padding(top = 12.dp)) {
                            if (isFolder) {
                                items(data.folders, key = { it.id }) { f ->
                                    Text(f.name, Modifier.fillMaxWidth().clickable { choose("folder:${f.id}") }.padding(vertical = 14.dp))
                                    HorizontalDivider()
                                }
                            } else {
                                items(data.notes.sortedByDescending { it.text.contains("☐") || it.text.contains("☑") }, key = { it.id }) { n ->
                                    Column(Modifier.fillMaxWidth().clickable { choose("note:${n.id}") }.padding(vertical = 12.dp)) {
                                        Text(n.title.ifBlank { "Sans titre" }, style = MaterialTheme.typography.titleMedium)
                                        Text(n.text.lineSequence().firstOrNull() ?: "", style = MaterialTheme.typography.bodySmall, maxLines = 1)
                                    }
                                    HorizontalDivider()
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}
