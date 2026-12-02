package fr.ewenbarot.takeanote.ui

import android.annotation.SuppressLint
import android.app.DatePickerDialog
import android.app.TimePickerDialog
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.provider.OpenableColumns
import android.webkit.JavascriptInterface
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Toast
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.automirrored.filled.DriveFileMove
import androidx.compose.material.icons.filled.CloudOff
import androidx.compose.material.icons.filled.CreateNewFolder
import androidx.compose.material.icons.filled.Delete
import androidx.compose.material.icons.filled.Done
import androidx.compose.material.icons.filled.Folder
import androidx.compose.material.icons.filled.Notifications
import androidx.compose.material.icons.filled.Palette
import androidx.compose.material.icons.filled.PushPin
import androidx.compose.material.icons.filled.Visibility
import androidx.compose.material.icons.outlined.PushPin
import androidx.compose.material3.AlertDialog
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
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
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
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import okhttp3.Request
import java.time.LocalDateTime
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale

private val COLORS = listOf(null to "Aucune", "coral" to "Corail", "yellow" to "Jaune", "green" to "Vert", "teal" to "Sarcelle",
    "blue" to "Bleu", "purple" to "Violet", "pink" to "Rose", "gray" to "Gris")

/** Page de l'éditeur (assets) avec le JavaScript TipTap intégré. */
private fun editorPage(context: Context): String {
    val html = context.assets.open("editor/editor.html").bufferedReader().use { it.readText() }
    val js = context.assets.open("editor/editor.js").bufferedReader().use { it.readText() }
    return html.replace("/*EDITOR_JS*/", js.replace("</script>", "<\\/script>"))
}

/** Pont JS → Kotlin (appelé depuis le fil du WebView : on repasse sur le fil principal). */
private class EditorBridge(
    val onReadyCb: () -> Unit,
    val onChangeCb: (String) -> Unit,
    val onFileCb: () -> Unit,
    val onLinkCb: (String) -> Unit,
    val onOpenCb: (String) -> Unit,
) {
    private val main = Handler(Looper.getMainLooper())
    @JavascriptInterface fun onReady() { main.post(onReadyCb) }
    @JavascriptInterface fun onChange(html: String) { main.post { onChangeCb(html) } }
    @JavascriptInterface fun requestFile() { main.post(onFileCb) }
    @JavascriptInterface fun requestLink(current: String) { main.post { onLinkCb(current) } }
    @JavascriptInterface fun openLink(url: String) { main.post { onOpenCb(url) } }
}

private fun js(s: String) = JsonPrimitive(s).toString()

/**
 * Écran d'une note — même éditeur riche que le web (TipTap embarqué), utilisable hors-ligne.
 * Titre natif en haut, éditeur en dessous, barre de mise en forme au-dessus du clavier.
 */
@OptIn(ExperimentalMaterial3Api::class, ExperimentalLayoutApi::class)
@SuppressLint("SetJavaScriptEnabled")
@Composable
fun NoteScreen(repo: Repository, noteIdArg: String, onClose: () -> Unit) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val data by repo.data.collectAsState()
    val syncState by repo.state.collectAsState()
    var noteId by remember { mutableStateOf(noteIdArg.takeUnless { it == MainActivity.NEW_NOTE }) }
    val note = noteId?.let { repo.note(it) }
    val dark = isDark(data.user?.theme ?: "auto")
    val editable = note == null || note.canEdit

    var title by remember { mutableStateOf(note?.title ?: "") }
    var html by remember { mutableStateOf(note?.html ?: "") }
    var dirty by remember { mutableIntStateOf(0) }
    var saved by remember { mutableStateOf(true) }
    var showReminders by remember { mutableStateOf(false) }
    var showColors by remember { mutableStateOf(false) }
    var confirmDelete by remember { mutableStateOf(false) }
    var showMove by remember { mutableStateOf(false) }
    var linkDialog by remember { mutableStateOf<String?>(null) }
    var uploading by remember { mutableStateOf(false) }
    var webView by remember { mutableStateOf<WebView?>(null) }

    suspend fun persist(t: String, h: String) {
        val empty = t.isBlank() && HtmlBlocks.toText(h).isBlank()
        val id = noteId
        if (id == null) {
            if (!empty) noteId = repo.createNote(t, h)
        } else {
            val current = repo.note(id)
            if (current == null || current.title != t || current.html != h) repo.saveNote(id, t, h)
        }
        saved = true
    }

    // Enregistrement automatique 800 ms après la dernière frappe, et à la fermeture (même hors-ligne).
    LaunchedEffect(dirty) {
        if (dirty == 0 || !editable) return@LaunchedEffect
        saved = false
        delay(800)
        persist(title, html)
    }
    DisposableEffect(Unit) {
        onDispose {
            if (editable && dirty > 0) {
                val t = title
                val h = html
                CoroutineScope(Dispatchers.Default).launch { persist(t, h) }
            }
        }
    }

    val pickFile = rememberLauncherForActivityResult(ActivityResultContracts.GetContent()) { uri: Uri? ->
        if (uri == null) return@rememberLauncherForActivityResult
        scope.launch {
            uploading = true
            try {
                // La note doit exister côté serveur avant d'y joindre un fichier.
                if (noteId == null) { persist(title, html) }
                val id = noteId ?: throw IllegalStateException("Écris d'abord quelque chose dans la note")
                val (name, mime, bytes) = withContext(Dispatchers.IO) {
                    val cr = context.contentResolver
                    val n = cr.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { c ->
                        if (c.moveToFirst()) c.getString(0) else null
                    } ?: "fichier"
                    Triple(n, cr.getType(uri) ?: "application/octet-stream", cr.openInputStream(uri)!!.use { it.readBytes() })
                }
                val f = repo.upload(id, name, mime, bytes)
                webView?.evaluateJavascript("TAN.insertFile(${js(f.url)}, ${js(f.name)}, ${f.isImage})", null)
            } catch (e: Exception) {
                Toast.makeText(context, e.message ?: "Envoi impossible", Toast.LENGTH_LONG).show()
            } finally {
                uploading = false
            }
        }
    }

    val bg = noteColor(note?.color, dark) ?: MaterialTheme.colorScheme.background
    val status = when {
        note != null && note.permission == "read" -> "Lecture seule · ${note.ownerName}"
        uploading -> "Envoi du fichier…"
        !saved -> "Modification…"
        syncState == Repository.SyncState.OFFLINE || (noteId?.startsWith("temp-") == true) -> "Enregistré sur le téléphone"
        note?.permission == "write" -> "Partagée par ${note.ownerName}"
        else -> "Enregistré"
    }

    Scaffold(
        containerColor = bg,
        topBar = {
            TopAppBar(
                colors = TopAppBarDefaults.topAppBarColors(containerColor = bg),
                navigationIcon = { IconButton(onClose) { Icon(Icons.AutoMirrored.Filled.ArrowBack, "Retour") } },
                title = {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        val icon = when {
                            note?.permission == "read" -> Icons.Default.Visibility
                            syncState == Repository.SyncState.OFFLINE -> Icons.Default.CloudOff
                            else -> Icons.Default.Done
                        }
                        Icon(icon, null, Modifier.size(16.dp), tint = MaterialTheme.colorScheme.onSurfaceVariant)
                        Spacer(Modifier.width(6.dp))
                        Text(status, style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                },
                actions = {
                    if (note != null && !note.id.startsWith("temp-")) {
                        if (note.canEdit) {
                            IconButton({ scope.launch { runCatching { repo.setPinned(note.id, !note.pinned) } } }) {
                                Icon(if (note.pinned) Icons.Filled.PushPin else Icons.Outlined.PushPin, "Épingler",
                                    tint = if (note.pinned) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurface)
                            }
                            IconButton({ showColors = true }) { Icon(Icons.Default.Palette, "Couleur") }
                        }
                        if (note.permission == "owner") IconButton({ showMove = true }) { Icon(Icons.AutoMirrored.Filled.DriveFileMove, "Changer de dossier") }
                        IconButton({ showReminders = true }) {
                            val has = data.reminders.any { it.noteId == note.id }
                            Icon(Icons.Default.Notifications, "Rappels", tint = if (has) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurface)
                        }
                        if (note.permission == "owner") IconButton({ confirmDelete = true }) { Icon(Icons.Default.Delete, "Corbeille") }
                    }
                },
            )
        },
    ) { pad ->
        Column(Modifier.fillMaxSize().padding(pad).imePadding()) {
            BasicTextField(
                value = title,
                onValueChange = { title = it; dirty++ },
                readOnly = !editable,
                singleLine = false,
                textStyle = TextStyle(fontSize = 26.sp, fontWeight = FontWeight.Bold, color = MaterialTheme.colorScheme.onBackground, lineHeight = 32.sp),
                cursorBrush = SolidColor(MaterialTheme.colorScheme.primary),
                keyboardOptions = KeyboardOptions(imeAction = ImeAction.Next),
                modifier = Modifier.fillMaxWidth().padding(horizontal = 20.dp, vertical = 6.dp),
                decorationBox = { inner ->
                    if (title.isEmpty()) Text("Titre", fontSize = 26.sp, fontWeight = FontWeight.Bold, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    inner()
                },
            )
            // Dossier, tags, rappels
            val folder = note?.folderId?.let { fid -> data.folders.firstOrNull { it.id == fid } }
            val reminders = note?.let { n -> data.reminders.filter { it.noteId == n.id } }.orEmpty()
            if (folder != null || note?.tags?.isNotEmpty() == true || reminders.isNotEmpty()) {
                FlowRow(Modifier.padding(horizontal = 20.dp, vertical = 2.dp), horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    folder?.let { f ->
                        Chip(f.name, Icons.Default.Folder, onClick = if (note?.permission == "owner") ({ showMove = true }) else null)
                    }
                    note?.tags?.forEach { Chip("#$it") }
                    reminders.forEach { r ->
                        val t = runCatching { java.time.Instant.parse(r.dueAt).atZone(ZoneId.systemDefault()).format(DateTimeFormatter.ofPattern("d MMM HH:mm", Locale.FRENCH)) }.getOrDefault("")
                        Chip(t, Icons.Default.Notifications, accent = true)
                    }
                }
            }
            Spacer(Modifier.size(4.dp))

            // Éditeur riche (WebView) : chargé une fois par note, le contenu ne bouge plus ensuite.
            val api = repo.api()
            val server = repo.serverUrl
            AndroidView(
                modifier = Modifier.fillMaxSize(),
                factory = { ctx ->
                    WebView(ctx).apply {
                        setBackgroundColor(0)
                        settings.javaScriptEnabled = true
                        settings.domStorageEnabled = false
                        settings.allowFileAccess = false
                        addJavascriptInterface(
                            EditorBridge(
                                onReadyCb = {
                                    val init = buildJsonObject { put("html", html); put("editable", editable); put("dark", dark) }
                                    evaluateJavascript("TAN.init($init)", null)
                                },
                                onChangeCb = { h -> if (h != html) { html = h; dirty++ } },
                                onFileCb = { pickFile.launch("*/*") },
                                onLinkCb = { current -> linkDialog = current },
                                onOpenCb = { url ->
                                    val full = if (url.startsWith("/")) server + url else url
                                    runCatching { ctx.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(full))) }
                                },
                            ),
                            "AndroidBridge",
                        )
                        webViewClient = object : WebViewClient() {
                            // Images / pièces jointes du serveur : on ajoute le jeton de l'appareil.
                            override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? {
                                val url = request.url.toString()
                                if (!url.startsWith(server)) return null
                                return runCatching {
                                    val req = Request.Builder().url(url).apply { api.authHeader()?.let { header("Authorization", it) } }.build()
                                    val res = Api.client.newCall(req).execute()
                                    WebResourceResponse(res.header("Content-Type")?.substringBefore(";") ?: "application/octet-stream", "utf-8", res.body?.byteStream())
                                }.getOrNull()
                            }
                            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                                runCatching { ctx.startActivity(Intent(Intent.ACTION_VIEW, request.url)) }
                                return true
                            }
                        }
                        loadDataWithBaseURL("$server/", editorPage(ctx), "text/html", "utf-8", null)
                        webView = this
                    }
                },
            )
        }
    }

    linkDialog?.let { current ->
        var url by remember(current) { mutableStateOf(current.ifBlank { "https://" }) }
        AlertDialog(
            onDismissRequest = { linkDialog = null },
            title = { Text("Lien") },
            text = {
                OutlinedTextField(url, { url = it }, singleLine = true, label = { Text("Adresse") },
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri))
            },
            confirmButton = {
                TextButton({ webView?.evaluateJavascript("TAN.setLink(${js(url.trim().takeUnless { it == "https://" } ?: "")})", null); linkDialog = null }) { Text("OK") }
            },
            dismissButton = {
                if (current.isNotBlank()) TextButton({ webView?.evaluateJavascript("TAN.setLink('')", null); linkDialog = null }) { Text("Retirer le lien") }
                else TextButton({ linkDialog = null }) { Text("Annuler") }
            },
        )
    }

    if (showColors && note != null) {
        AlertDialog(
            onDismissRequest = { showColors = false },
            title = { Text("Couleur") },
            text = {
                FlowRow(horizontalArrangement = Arrangement.spacedBy(10.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    COLORS.forEach { (id, label) ->
                        val c = noteColor(id, dark) ?: MaterialTheme.colorScheme.surface
                        Box(
                            Modifier.size(44.dp).clip(CircleShape).background(c)
                                .border(if (note.color == id) 3.dp else 1.dp, if (note.color == id) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.outline, CircleShape)
                                .clickable { showColors = false; scope.launch { runCatching { repo.setColor(note.id, id) } } },
                            contentAlignment = Alignment.Center,
                        ) { if (id == null) Text("∅", color = MaterialTheme.colorScheme.onSurfaceVariant) }
                    }
                }
            },
            confirmButton = { TextButton({ showColors = false }) { Text("Fermer") } },
        )
    }

    if (showMove && note != null) MoveDialog(repo, note.id, note.folderId, onClose = { showMove = false })
    if (showReminders && note != null) ReminderDialog(repo, note.id, HtmlBlocks.tasks(html).map { it.text }, onClose = { showReminders = false })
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
private fun Chip(text: String, icon: androidx.compose.ui.graphics.vector.ImageVector? = null, accent: Boolean = false, onClick: (() -> Unit)? = null) {
    Row(
        Modifier.clip(RoundedCornerShape(50)).background(if (accent) MaterialTheme.colorScheme.primaryContainer else MaterialTheme.colorScheme.surfaceVariant)
            .then(if (onClick != null) Modifier.clickable(onClick = onClick) else Modifier)
            .padding(horizontal = 10.dp, vertical = 4.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        if (icon != null) {
            Icon(icon, null, Modifier.size(14.dp), tint = if (accent) MaterialTheme.colorScheme.onPrimaryContainer else MaterialTheme.colorScheme.onSurfaceVariant)
            Spacer(Modifier.width(4.dp))
        }
        Text(text, style = MaterialTheme.typography.labelMedium, color = if (accent) MaterialTheme.colorScheme.onPrimaryContainer else MaterialTheme.colorScheme.onSurfaceVariant)
    }
}

// ---------- Changer de dossier ----------

/** Choix du dossier parmi MES dossiers (arborescence), avec création d'un nouveau dossier sur place. */
@Composable
private fun MoveDialog(repo: Repository, noteId: String, currentFolderId: String?, onClose: () -> Unit) {
    val scope = rememberCoroutineScope()
    val data by repo.data.collectAsState()
    val me = data.user?.id
    val mine = data.folders.filter { me == null || it.ownerId == me }
    // Arborescence à plat : (dossier, profondeur)
    val tree = remember(mine) {
        val children = mine.groupBy { f -> f.parentId?.takeIf { p -> mine.any { it.id == p } } }
        val out = mutableListOf<Pair<fr.ewenbarot.takeanote.data.Folder, Int>>()
        fun walk(parent: String?, depth: Int) {
            children[parent].orEmpty().sortedBy { it.name.lowercase() }.forEach { out += it to depth; walk(it.id, depth + 1) }
        }
        walk(null, 0)
        out
    }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    var creating by remember { mutableStateOf(false) }
    var newName by remember { mutableStateOf("") }
    var newParent by remember { mutableStateOf<String?>(null) }

    fun move(folderId: String?) {
        if (busy) return
        busy = true
        scope.launch {
            try {
                repo.moveNote(noteId, folderId)
                onClose()
            } catch (e: Exception) {
                error = "Impossible de déplacer la note (connexion au serveur requise)"
            } finally {
                busy = false
            }
        }
    }

    AlertDialog(
        onDismissRequest = onClose,
        title = { Text(if (creating) "Nouveau dossier" else "Ranger dans…") },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                if (creating) {
                    OutlinedTextField(newName, { newName = it }, singleLine = true, label = { Text("Nom") }, modifier = Modifier.fillMaxWidth())
                    Spacer(Modifier.size(8.dp))
                    Text("Dans", style = MaterialTheme.typography.labelLarge)
                    FolderOption("Racine (aucun dossier parent)", 0, newParent == null) { newParent = null }
                    tree.forEach { (f, depth) -> FolderOption(f.name, depth, newParent == f.id) { newParent = f.id } }
                } else {
                    FolderOption("Aucun dossier", 0, currentFolderId == null) { move(null) }
                    tree.forEach { (f, depth) -> FolderOption(f.name, depth, currentFolderId == f.id) { move(f.id) } }
                    if (tree.isEmpty()) Text("Tu n'as pas encore de dossier.", style = MaterialTheme.typography.bodySmall, modifier = Modifier.padding(vertical = 6.dp))
                    TextButton({ creating = true; newParent = null }) {
                        Icon(Icons.Default.CreateNewFolder, null, Modifier.size(18.dp))
                        Spacer(Modifier.width(6.dp))
                        Text("Nouveau dossier")
                    }
                }
                error?.let { Text(it, color = MaterialTheme.colorScheme.error) }
            }
        },
        confirmButton = {
            if (creating) TextButton(
                enabled = newName.isNotBlank() && !busy,
                onClick = {
                    busy = true
                    scope.launch {
                        try {
                            val f = repo.createFolder(newName.trim(), newParent)
                            busy = false
                            move(f.id)
                        } catch (e: Exception) {
                            error = "Impossible de créer le dossier (connexion au serveur requise)"
                            busy = false
                        }
                    }
                },
            ) { Text("Créer et ranger") }
            else TextButton(onClose) { Text("Fermer") }
        },
        dismissButton = { if (creating) TextButton({ creating = false }) { Text("Retour") } },
    )
}

@Composable
private fun FolderOption(name: String, depth: Int, selected: Boolean, onClick: () -> Unit) {
    Row(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(10.dp))
            .background(if (selected) MaterialTheme.colorScheme.primaryContainer else Color.Transparent)
            .clickable(onClick = onClick)
            .padding(start = (12 + depth * 18).dp, end = 12.dp, top = 10.dp, bottom = 10.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Icon(Icons.Default.Folder, null, Modifier.size(18.dp),
            tint = if (selected) MaterialTheme.colorScheme.onPrimaryContainer else MaterialTheme.colorScheme.onSurfaceVariant)
        Spacer(Modifier.width(10.dp))
        Text(name, color = if (selected) MaterialTheme.colorScheme.onPrimaryContainer else MaterialTheme.colorScheme.onSurface,
            fontWeight = if (selected) FontWeight.SemiBold else FontWeight.Normal, maxLines = 1)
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
