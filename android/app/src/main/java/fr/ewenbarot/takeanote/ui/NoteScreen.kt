package fr.ewenbarot.takeanote.ui

import android.annotation.SuppressLint
import android.app.DatePickerDialog
import android.app.TimePickerDialog
import android.content.Intent
import android.net.Uri
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.Delete
import androidx.compose.material.icons.filled.Notifications
import androidx.compose.material.icons.filled.OpenInBrowser
import androidx.compose.material.icons.filled.PushPin
import androidx.compose.material.icons.outlined.CheckBox
import androidx.compose.material.icons.outlined.PushPin
import androidx.compose.material.icons.automirrored.outlined.ShortText
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.BottomAppBar
import androidx.compose.material3.Checkbox
import androidx.compose.material3.CheckboxDefaults
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ExposedDropdownMenuBox
import androidx.compose.material3.ExposedDropdownMenuDefaults
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.MenuAnchorType
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import fr.ewenbarot.takeanote.MainActivity
import fr.ewenbarot.takeanote.data.Api
import fr.ewenbarot.takeanote.data.HtmlBlocks
import fr.ewenbarot.takeanote.data.Repository
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import okhttp3.Request
import java.time.LocalDateTime
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale

private data class Line(val id: Long, val isTask: Boolean, val text: String, val checked: Boolean)

/**
 * Écran d'une note.
 *  - note « simple » (texte + checklists) : éditée ici, même hors-ligne ;
 *  - note riche (images, titres, code…) : affichée telle quelle, à modifier sur le web.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun NoteScreen(repo: Repository, noteIdArg: String, onClose: () -> Unit) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val data by repo.data.collectAsState()
    var noteId by remember { mutableStateOf(noteIdArg.takeUnless { it == MainActivity.NEW_NOTE }) }
    val note = noteId?.let { repo.note(it) }
    val dark = isDark(data.user?.theme ?: "auto")

    val editable = note == null || (note.canEdit && HtmlBlocks.isSimple(note.html))
    var title by remember { mutableStateOf(note?.title ?: "") }
    val rows = remember {
        mutableStateListOf<Line>().apply {
            HtmlBlocks.toBlocks(note?.html ?: "").forEachIndexed { i, b ->
                add(Line(i.toLong(), b is HtmlBlocks.Task, b.text, (b as? HtmlBlocks.Task)?.checked ?: false))
            }
        }
    }
    var nextId by remember { mutableStateOf(rows.size.toLong() + 1) }
    var dirty by remember { mutableStateOf(0) }
    var showReminders by remember { mutableStateOf(false) }
    var confirmDelete by remember { mutableStateOf(false) }

    fun html(): String = HtmlBlocks.fromBlocks(rows.flatMap { r ->
        if (r.isTask) listOf(HtmlBlocks.Task(r.text, r.checked)) else r.text.split("\n").map { HtmlBlocks.Para(it) }
    })

    suspend fun persist() {
        val h = html()
        val empty = title.isBlank() && rows.all { it.text.isBlank() }
        val id = noteId
        if (id == null) {
            if (!empty) noteId = repo.createNote(title, h)
        } else {
            val current = repo.note(id)
            if (current != null && (current.title != title || current.html != h)) repo.saveNote(id, title, h)
        }
    }

    // Sauvegarde automatique (1 s après la dernière frappe) et à la fermeture.
    LaunchedEffect(dirty) {
        if (dirty == 0 || !editable) return@LaunchedEffect
        delay(1000)
        persist()
    }
    DisposableEffect(Unit) {
        // L'écran se ferme : on enregistre hors du cycle de vie de l'écran (son scope est annulé).
        onDispose { if (editable && dirty > 0) CoroutineScope(Dispatchers.Default).launch { persist() } }
    }
    fun change() { dirty++ }

    val bg = noteColor(note?.color, dark) ?: MaterialTheme.colorScheme.background

    Scaffold(
        containerColor = bg,
        topBar = {
            TopAppBar(
                colors = TopAppBarDefaults.topAppBarColors(containerColor = bg),
                navigationIcon = { IconButton(onClose) { Icon(Icons.AutoMirrored.Filled.ArrowBack, "Retour") } },
                title = {
                    Text(
                        when {
                            note == null -> "Nouvelle note"
                            note.permission == "read" -> "Lecture seule · ${note.ownerName}"
                            note.permission == "write" -> "Partagée par ${note.ownerName}"
                            else -> ""
                        },
                        style = MaterialTheme.typography.bodySmall,
                    )
                },
                actions = {
                    if (note != null && !note.id.startsWith("temp-")) {
                        if (note.canEdit) IconButton({ scope.launch { runCatching { repo.setPinned(note.id, !note.pinned) } } }) {
                            Icon(if (note.pinned) Icons.Filled.PushPin else Icons.Outlined.PushPin, "Épingler")
                        }
                        IconButton({ showReminders = true }) { Icon(Icons.Default.Notifications, "Rappels") }
                        if (!editable) IconButton({
                            context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(repo.serverUrl)))
                        }) { Icon(Icons.Default.OpenInBrowser, "Modifier sur le web") }
                        if (note.permission == "owner") IconButton({ confirmDelete = true }) { Icon(Icons.Default.Delete, "Corbeille") }
                    }
                },
            )
        },
        bottomBar = {
            if (editable) BottomAppBar(containerColor = bg) {
                TextButton({ rows.add(Line(nextId++, false, "", false)); change() }) {
                    Icon(Icons.AutoMirrored.Outlined.ShortText, null); Spacer(Modifier.width(6.dp)); Text("Texte")
                }
                TextButton({ rows.add(Line(nextId++, true, "", false)); change() }) {
                    Icon(Icons.Outlined.CheckBox, null); Spacer(Modifier.width(6.dp)); Text("Case à cocher")
                }
            }
        },
    ) { pad ->
        Column(Modifier.fillMaxSize().padding(pad).imePadding().padding(horizontal = 20.dp)) {
            BasicTextField(
                value = title,
                onValueChange = { title = it; change() },
                readOnly = !editable,
                textStyle = TextStyle(fontSize = 26.sp, fontWeight = FontWeight.Bold, color = MaterialTheme.colorScheme.onBackground),
                cursorBrush = SolidColor(MaterialTheme.colorScheme.primary),
                modifier = Modifier.fillMaxWidth().padding(vertical = 8.dp),
                decorationBox = { inner ->
                    if (title.isEmpty()) Text("Titre", fontSize = 26.sp, fontWeight = FontWeight.Bold, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    inner()
                },
            )
            if (note != null && note.tags.isNotEmpty()) {
                Text(note.tags.joinToString(" ") { "#$it" }, style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            if (editable) {
                LazyColumn(Modifier.fillMaxSize()) {
                    itemsIndexed(rows, key = { _, r -> r.id }) { i, r -> EditRow(r, i, rows, onChange = ::change, newId = { nextId++ }) }
                }
            } else if (note != null) {
                RichView(repo, note.html, dark, onToggle = { idx -> scope.launch { repo.toggleTask(note.id, idx) } }, canToggle = note.canEdit)
            }
        }
    }

    if (showReminders && note != null) ReminderDialog(repo, note.id, HtmlBlocks.tasks(note.html).map { it.text }, onClose = { showReminders = false })
    if (confirmDelete && note != null) {
        AlertDialog(
            onDismissRequest = { confirmDelete = false },
            title = { Text("Mettre à la corbeille ?") },
            text = { Text(if (note.shared) "Elle disparaîtra aussi chez les personnes avec qui elle est partagée. Restaurable 30 jours depuis le web." else "Restaurable 30 jours depuis le web. Ses rappels sont annulés.") },
            confirmButton = { TextButton({ confirmDelete = false; dirty = 0; scope.launch { repo.trash(note.id); onClose() } }) { Text("Corbeille") } },
            dismissButton = { TextButton({ confirmDelete = false }) { Text("Annuler") } },
        )
    }
}

@Composable
private fun EditRow(r: Line, index: Int, rows: MutableList<Line>, onChange: () -> Unit, newId: () -> Long) {
    val color = MaterialTheme.colorScheme.onBackground
    Row(verticalAlignment = Alignment.Top, modifier = Modifier.fillMaxWidth().padding(vertical = 2.dp)) {
        if (r.isTask) {
            Checkbox(
                checked = r.checked,
                onCheckedChange = { rows[index] = r.copy(checked = it); onChange() },
                colors = CheckboxDefaults.colors(checkedColor = MaterialTheme.colorScheme.primary),
                modifier = Modifier.size(40.dp),
            )
        }
        BasicTextField(
            value = r.text,
            onValueChange = { rows[index] = r.copy(text = it); onChange() },
            singleLine = r.isTask,
            textStyle = TextStyle(
                fontSize = 17.sp,
                color = if (r.isTask && r.checked) MaterialTheme.colorScheme.onSurfaceVariant else color,
                textDecoration = if (r.isTask && r.checked) TextDecoration.LineThrough else null,
            ),
            cursorBrush = SolidColor(MaterialTheme.colorScheme.primary),
            keyboardOptions = KeyboardOptions(imeAction = if (r.isTask) ImeAction.Next else ImeAction.Default),
            keyboardActions = KeyboardActions(onNext = { rows.add(index + 1, Line(newId(), true, "", false)); onChange() }),
            modifier = Modifier.weight(1f).padding(top = if (r.isTask) 10.dp else 6.dp, bottom = 6.dp),
            decorationBox = { inner ->
                if (r.text.isEmpty()) Text(if (r.isTask) "Élément" else "Écris ta note…", fontSize = 17.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                inner()
            },
        )
        if (r.isTask || rows.size > 1) {
            IconButton({ rows.removeAt(index); onChange() }, Modifier.size(40.dp)) {
                Icon(Icons.Default.Close, "Supprimer la ligne", Modifier.size(18.dp), tint = MaterialTheme.colorScheme.onSurfaceVariant)
            }
        }
    }
}

/** Rendu d'une note riche (images servies par le serveur avec le jeton de l'appareil). Les cases restent cochables. */
@SuppressLint("SetJavaScriptEnabled")
@Composable
private fun RichView(repo: Repository, html: String, dark: Boolean, onToggle: (Int) -> Unit, canToggle: Boolean) {
    val tasks = HtmlBlocks.tasks(html)
    Column(Modifier.fillMaxSize()) {
        if (tasks.isNotEmpty()) {
            tasks.forEach { t ->
                Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.fillMaxWidth().clickable(enabled = canToggle) { onToggle(t.index) }) {
                    Checkbox(t.checked, if (canToggle) { _ -> onToggle(t.index) } else null)
                    Text(t.text, textDecoration = if (t.checked) TextDecoration.LineThrough else null)
                }
            }
            HorizontalDivider(Modifier.padding(vertical = 8.dp))
        }
        val api = repo.api()
        val text = if (dark) "#F2F0ED" else "#1C1B22"
        val page = """<html><head><meta name="viewport" content="width=device-width, initial-scale=1">
            <style>body{font-family:sans-serif;font-size:16px;line-height:1.55;color:$text;background:transparent;margin:0;padding:4px 0 40px}
            img{max-width:100%;border-radius:10px}pre{background:rgba(127,127,127,.15);padding:10px;border-radius:8px;overflow-x:auto}
            blockquote{border-left:3px solid #E5553A;margin:8px 0;padding:2px 12px}a{color:#E5553A}
            ul[data-type=taskList]{display:none}</style></head><body>$html</body></html>"""
        AndroidView(
            modifier = Modifier.fillMaxSize(),
            factory = { ctx ->
                WebView(ctx).apply {
                    setBackgroundColor(0)
                    settings.javaScriptEnabled = false
                    webViewClient = object : WebViewClient() {
                        override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? {
                            val url = request.url.toString()
                            if (!url.startsWith(repo.serverUrl)) return null
                            return runCatching {
                                val req = Request.Builder().url(url).apply { api.authHeader()?.let { header("Authorization", it) } }.build()
                                val res = Api.client.newCall(req).execute()
                                WebResourceResponse(res.header("Content-Type")?.substringBefore(";") ?: "application/octet-stream", "utf-8", res.body?.byteStream())
                            }.getOrNull()
                        }
                        override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                            ctx.startActivity(Intent(Intent.ACTION_VIEW, request.url))
                            return true
                        }
                    }
                }
            },
            update = { it.loadDataWithBaseURL(repo.serverUrl + "/", page, "text/html", "utf-8", null) },
        )
    }
}

// ---------- Rappels ----------

private val REPEATS = listOf("none" to "Une fois", "daily" to "Tous les jours", "weekly" to "Toutes les semaines", "monthly" to "Tous les mois")

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun ReminderDialog(repo: Repository, noteId: String, tasks: List<String>, onClose: () -> Unit) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val data by repo.data.collectAsState()
    val reminders = data.reminders.filter { it.noteId == noteId }
    var at by remember { mutableStateOf(LocalDateTime.now().plusHours(1).withMinute(0).withSecond(0).withNano(0)) }
    var repeat by remember { mutableStateOf("none") }
    var task by remember { mutableStateOf<String?>(null) }
    var error by remember { mutableStateOf<String?>(null) }
    var repeatOpen by remember { mutableStateOf(false) }
    var taskOpen by remember { mutableStateOf(false) }
    val fmt = DateTimeFormatter.ofPattern("EEE d MMM 'à' HH:mm", Locale.FRENCH)

    AlertDialog(
        onDismissRequest = onClose,
        title = { Text("Rappels") },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                reminders.forEach { r ->
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Column(Modifier.weight(1f)) {
                            Text(runCatching { java.time.Instant.parse(r.dueAt).atZone(ZoneId.systemDefault()).format(fmt) }.getOrDefault(r.dueAt), fontWeight = FontWeight.Medium)
                            Text(listOfNotNull(REPEATS.first { it.first == r.repeat }.second, r.taskLabel?.let { "☐ $it" }).joinToString(" · "), style = MaterialTheme.typography.bodySmall)
                        }
                        IconButton({ scope.launch { runCatching { repo.deleteReminder(r.id) }.onFailure { error = it.message } } }) { Icon(Icons.Default.Delete, "Supprimer") }
                    }
                }
                if (reminders.isNotEmpty()) HorizontalDivider()
                Text(at.format(fmt), modifier = Modifier.fillMaxWidth().background(MaterialTheme.colorScheme.surfaceVariant).clickable {
                    DatePickerDialog(context, { _, y, m, d ->
                        TimePickerDialog(context, { _, h, min -> at = LocalDateTime.of(y, m + 1, d, h, min) }, at.hour, at.minute, true).show()
                    }, at.year, at.monthValue - 1, at.dayOfMonth).show()
                }.padding(12.dp))
                ExposedDropdownMenuBox(repeatOpen, { repeatOpen = it }) {
                    OutlinedTextField(REPEATS.first { it.first == repeat }.second, {}, readOnly = true, label = { Text("Répétition") },
                        trailingIcon = { ExposedDropdownMenuDefaults.TrailingIcon(repeatOpen) },
                        modifier = Modifier.menuAnchor(MenuAnchorType.PrimaryNotEditable).fillMaxWidth())
                    ExposedDropdownMenu(repeatOpen, { repeatOpen = false }) {
                        REPEATS.forEach { (k, v) -> DropdownMenuItem(text = { Text(v) }, onClick = { repeat = k; repeatOpen = false }) }
                    }
                }
                if (tasks.isNotEmpty()) {
                    ExposedDropdownMenuBox(taskOpen, { taskOpen = it }) {
                        OutlinedTextField(task ?: "Toute la note", {}, readOnly = true, label = { Text("Sur un élément") },
                            trailingIcon = { ExposedDropdownMenuDefaults.TrailingIcon(taskOpen) },
                            modifier = Modifier.menuAnchor(MenuAnchorType.PrimaryNotEditable).fillMaxWidth())
                        ExposedDropdownMenu(taskOpen, { taskOpen = false }) {
                            DropdownMenuItem(text = { Text("Toute la note") }, onClick = { task = null; taskOpen = false })
                            tasks.forEach { t -> DropdownMenuItem(text = { Text(t) }, onClick = { task = t; taskOpen = false }) }
                        }
                    }
                }
                error?.let { Text(it, color = MaterialTheme.colorScheme.error) }
                Text("Les rappels sonnent sur ce téléphone, même hors-ligne.", style = MaterialTheme.typography.bodySmall)
            }
        },
        confirmButton = {
            TextButton({
                scope.launch {
                    try {
                        repo.addReminder(noteId, at.atZone(ZoneId.systemDefault()).toInstant().toString(), repeat, task)
                        error = null
                    } catch (e: Exception) {
                        error = "Impossible d'ajouter le rappel (connexion au serveur requise)"
                    }
                }
            }) { Text("Ajouter") }
        },
        dismissButton = { TextButton(onClose) { Text("Fermer") } },
    )
}
