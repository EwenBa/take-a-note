package fr.ewenbarot.takeanote

import android.os.Bundle
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.Checkbox
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.unit.dp
import androidx.lifecycle.lifecycleScope
import fr.ewenbarot.takeanote.data.HtmlBlocks
import fr.ewenbarot.takeanote.data.Repository
import fr.ewenbarot.takeanote.ui.TakeANoteTheme
import kotlinx.coroutines.launch

/** Ouverte par le widget « Note rapide » : une saisie, un bouton, et c'est enregistré (même hors-ligne). */
class QuickNoteActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val repo = Repository.get(this)
        if (repo.token == null) {
            Toast.makeText(this, "Connecte-toi d'abord dans l'appli", Toast.LENGTH_LONG).show()
            startActivity(android.content.Intent(this, MainActivity::class.java))
            return finish()
        }
        setContent {
            TakeANoteTheme(repo.theme) {
                var title by remember { mutableStateOf("") }
                var body by remember { mutableStateOf("") }
                var checklist by remember { mutableStateOf(false) }
                val focus = remember { FocusRequester() }
                Surface(shape = RoundedCornerShape(22.dp), color = MaterialTheme.colorScheme.surface) {
                    Column(Modifier.padding(20.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                        Text("Note rapide", style = MaterialTheme.typography.titleLarge)
                        OutlinedTextField(title, { title = it }, label = { Text("Titre (facultatif)") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                        OutlinedTextField(
                            body, { body = it },
                            label = { Text(if (checklist) "Une case par ligne" else "Note") },
                            modifier = Modifier.fillMaxWidth().heightIn(min = 120.dp).focusRequester(focus),
                        )
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Checkbox(checklist, { checklist = it })
                            Text("Checklist (une case par ligne)")
                        }
                        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.End) {
                            TextButton({ finish() }) { Text("Annuler") }
                            Button(
                                enabled = title.isNotBlank() || body.isNotBlank(),
                                onClick = {
                                    val lines = body.lines()
                                    val blocks = if (checklist) lines.filter { it.isNotBlank() }.map { HtmlBlocks.Task(it.trim(), false) }
                                    else lines.map { HtmlBlocks.Para(it) }
                                    lifecycleScope.launch {
                                        repo.createNote(title.trim(), HtmlBlocks.fromBlocks(blocks))
                                        Toast.makeText(this@QuickNoteActivity, "Note enregistrée", Toast.LENGTH_SHORT).show()
                                        finish()
                                    }
                                },
                            ) { Text("Enregistrer") }
                        }
                    }
                }
                androidx.compose.runtime.LaunchedEffect(Unit) { focus.requestFocus() }
            }
        }
    }
}
