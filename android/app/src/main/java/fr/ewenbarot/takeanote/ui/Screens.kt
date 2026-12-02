package fr.ewenbarot.takeanote.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.Logout
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.CloudOff
import androidx.compose.material.icons.filled.MoreVert
import androidx.compose.material.icons.filled.PushPin
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material.icons.filled.Search
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.FloatingActionButton
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import fr.ewenbarot.takeanote.BuildConfig
import fr.ewenbarot.takeanote.Updater
import fr.ewenbarot.takeanote.data.ApiException
import fr.ewenbarot.takeanote.data.Note
import fr.ewenbarot.takeanote.data.Highlight
import fr.ewenbarot.takeanote.data.Repository
import kotlinx.coroutines.launch
import java.io.IOException

@Composable
fun LogoMark(size: Int = 40) {
    Box(
        Modifier.size(size.dp).clip(RoundedCornerShape((size * 0.23).dp)).background(Coral),
        contentAlignment = Alignment.Center,
    ) {
        Box(Modifier.size((size * 0.5).dp, (size * 0.63).dp).clip(RoundedCornerShape((size * 0.075).dp)).background(Color.White)) {
            Box(Modifier.align(Alignment.TopEnd).padding(end = (size * 0.05).dp).size((size * 0.15).dp, (size * 0.27).dp).background(Ink))
        }
    }
}

@Composable
fun Wordmark(fontSize: Int = 22) {
    Row {
        Text("Take a ", fontSize = fontSize.sp, fontWeight = FontWeight.Medium)
        Text("NOTE", fontSize = fontSize.sp, fontWeight = FontWeight.Bold)
    }
}

// ---------- Connexion ----------

@Composable
fun LoginScreen(repo: Repository) {
    val scope = rememberCoroutineScope()
    var server by remember { mutableStateOf(repo.serverUrl) }
    var username by remember { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var totp by remember { mutableStateOf("") }
    var needTotp by remember { mutableStateOf(false) }
    var busy by remember { mutableStateOf(false) }
    val sessionMessage by repo.message.collectAsState()
    var error by remember { mutableStateOf<String?>(null) }

    Scaffold { pad ->
        Column(
            Modifier.fillMaxSize().padding(pad).imePadding().verticalScroll(rememberScrollState()).padding(24.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Spacer(Modifier.height(32.dp))
            LogoMark(72)
            Wordmark(28)
            Text("Connecte-toi à ton serveur Take a NOTE", color = MaterialTheme.colorScheme.onSurfaceVariant)
            OutlinedTextField(server, { server = it }, label = { Text("Adresse du serveur") }, singleLine = true, modifier = Modifier.fillMaxWidth(),
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri), supportingText = { Text("Chez toi ou via WireGuard") })
            OutlinedTextField(username, { username = it }, label = { Text("Identifiant") }, singleLine = true, modifier = Modifier.fillMaxWidth())
            OutlinedTextField(password, { password = it }, label = { Text("Mot de passe") }, singleLine = true, modifier = Modifier.fillMaxWidth(),
                visualTransformation = PasswordVisualTransformation(), keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password))
            if (needTotp) {
                OutlinedTextField(totp, { totp = it }, label = { Text("Code de double authentification") }, singleLine = true, modifier = Modifier.fillMaxWidth(),
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.NumberPassword))
            }
            (error ?: sessionMessage)?.let { Text(it, color = MaterialTheme.colorScheme.error) }
            Button(
                enabled = !busy && server.isNotBlank() && username.isNotBlank() && password.isNotBlank(),
                modifier = Modifier.fillMaxWidth().height(48.dp),
                onClick = {
                    busy = true
                    error = null
                    scope.launch {
                        try {
                            repo.login(server, username.trim(), password, totp.ifBlank { null })
                        } catch (e: ApiException) {
                            if (e.code == "totp_required") needTotp = true else error = e.message
                        } catch (e: IOException) {
                            error = "Serveur injoignable. Es-tu sur le Wi-Fi de la maison ou connecté à WireGuard ?"
                        } finally {
                            busy = false
                        }
                    }
                },
            ) { if (busy) CircularProgressIndicator(Modifier.size(20.dp), color = Color.White, strokeWidth = 2.dp) else Text("Se connecter") }
            Text("Pas de compte ? Demande à l'administrateur.", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
    }
}

// ---------- Mise à jour obligatoire ----------

@Composable
fun UpdateScreen(repo: Repository) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val info by repo.updateRequired.collectAsState()
    var progress by remember { mutableStateOf<Float?>(null) }
    var error by remember { mutableStateOf<String?>(null) }
    Scaffold { pad ->
        Column(
            Modifier.fillMaxSize().padding(pad).padding(28.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(16.dp, Alignment.CenterVertically),
        ) {
            LogoMark(72)
            Text("Mise à jour obligatoire", style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.Bold)
            Text(
                "Le serveur est passé à une nouvelle version (${info?.versionName ?: "?"}). " +
                    "Installe-la pour continuer : tes notes non envoyées sont gardées.",
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
            Text("Version installée : ${BuildConfig.VERSION_NAME}", style = MaterialTheme.typography.bodySmall)
            progress?.let { LinearProgressIndicator(progress = { it }, modifier = Modifier.fillMaxWidth()) }
            error?.let { Text(it, color = MaterialTheme.colorScheme.error) }
            Button(
                enabled = progress == null,
                modifier = Modifier.fillMaxWidth().height(48.dp),
                onClick = {
                    if (!Updater.canInstall(context)) {
                        Updater.openInstallPermission(context)
                        return@Button
                    }
                    progress = 0f
                    error = null
                    scope.launch {
                        try {
                            Updater.downloadAndInstall(context) { progress = it }
                        } catch (e: Exception) {
                            error = e.message ?: "Téléchargement impossible"
                        } finally {
                            progress = null
                        }
                    }
                },
            ) { Text(if (Updater.canInstall(context)) "Télécharger et installer" else "Autoriser l'installation") }
        }
    }
}

// ---------- Liste des notes ----------

private sealed interface Filter {
    data object All : Filter
    data object Pinned : Filter
    data object Shared : Filter
    data class InFolder(val id: String, val name: String) : Filter
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun NotesScreen(repo: Repository, onOpen: (String) -> Unit, onNew: () -> Unit, onExactAlarmHint: () -> Unit, needsExactAlarm: Boolean) {
    val scope = rememberCoroutineScope()
    val data by repo.data.collectAsState()
    val state by repo.state.collectAsState()
    val message by repo.message.collectAsState()
    var filter by remember { mutableStateOf<Filter>(Filter.All) }
    var query by remember { mutableStateOf("") }
    var menu by remember { mutableStateOf(false) }
    var confirmLogout by remember { mutableStateOf(false) }
    val dark = isDark(data.user?.theme ?: "auto")

    val notes = data.notes.filter { n ->
        when (val f = filter) {
            Filter.All -> true
            Filter.Pinned -> n.pinned
            Filter.Shared -> n.permission != "owner"
            is Filter.InFolder -> n.folderId == f.id
        }
    }.filter { n ->
        query.isBlank() || Highlight.matches(n.title, query) || Highlight.matches(n.text, query) || n.tags.any { Highlight.matches(it, query) }
    }.sortedWith(compareByDescending<Note> { it.pinned }.thenByDescending { it.updatedAt })

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Row(verticalAlignment = Alignment.CenterVertically) { LogoMark(30); Spacer(Modifier.width(10.dp)); Wordmark(20) } },
                actions = {
                    when (state) {
                        Repository.SyncState.SYNCING -> CircularProgressIndicator(Modifier.size(20.dp), strokeWidth = 2.dp)
                        Repository.SyncState.OFFLINE -> Icon(Icons.Default.CloudOff, "Hors-ligne", tint = MaterialTheme.colorScheme.onSurfaceVariant)
                        else -> IconButton({ scope.launch { repo.sync() } }) { Icon(Icons.Default.Refresh, "Synchroniser") }
                    }
                    IconButton({ menu = true }) { Icon(Icons.Default.MoreVert, "Menu") }
                    DropdownMenu(menu, { menu = false }) {
                        DropdownMenuItem(text = { Text("${data.user?.displayName ?: repo.userName} · v${BuildConfig.VERSION_NAME}") }, onClick = {}, enabled = false)
                        DropdownMenuItem(text = { Text("Se déconnecter") }, leadingIcon = { Icon(Icons.AutoMirrored.Filled.Logout, null) },
                            onClick = { menu = false; confirmLogout = true })
                    }
                },
            )
        },
        floatingActionButton = {
            FloatingActionButton(onNew, containerColor = MaterialTheme.colorScheme.primary) { Icon(Icons.Default.Add, "Nouvelle note", tint = Color.White) }
        },
    ) { pad ->
        Column(Modifier.fillMaxSize().padding(pad)) {
            if (state == Repository.SyncState.OFFLINE) Banner("Hors-ligne : tes modifications seront envoyées au retour du réseau.")
            message?.let { Banner(it) }
            if (needsExactAlarm) Banner("Autorise les alarmes exactes pour que les rappels sonnent à l'heure pile.", onClick = onExactAlarmHint)
            OutlinedTextField(
                query, { query = it }, placeholder = { Text("Rechercher") }, singleLine = true,
                leadingIcon = { Icon(Icons.Default.Search, null) },
                modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 4.dp),
                shape = RoundedCornerShape(14.dp),
            )
            LazyRow(contentPadding = PaddingValues(horizontal = 16.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                item { FilterChip(filter == Filter.All, { filter = Filter.All }, label = { Text("Toutes") }) }
                item { FilterChip(filter == Filter.Pinned, { filter = Filter.Pinned }, label = { Text("Épinglées") }) }
                item { FilterChip(filter == Filter.Shared, { filter = Filter.Shared }, label = { Text("Partagées") }) }
                items(data.folders, key = { it.id }) { f ->
                    FilterChip((filter as? Filter.InFolder)?.id == f.id, { filter = Filter.InFolder(f.id, f.name) }, label = { Text(f.name) })
                }
            }
            if (notes.isEmpty()) {
                Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                    Text(if (data.notes.isEmpty()) "Aucune note pour l'instant.\nAppuie sur + pour commencer." else "Aucune note ici.",
                        color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
            } else {
                LazyColumn(contentPadding = PaddingValues(16.dp, 8.dp, 16.dp, 96.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    items(notes, key = { it.id }) { n -> NoteCard(n, dark, query, Modifier.animateItem()) { onOpen(n.id) } }
                }
            }
        }
    }

    if (confirmLogout) {
        AlertDialog(
            onDismissRequest = { confirmLogout = false },
            title = { Text("Se déconnecter ?") },
            text = { Text("Les modifications pas encore envoyées seront perdues (${repo.pendingCount()} en attente).") },
            confirmButton = { TextButton({ confirmLogout = false; scope.launch { repo.logout() } }) { Text("Déconnexion") } },
            dismissButton = { TextButton({ confirmLogout = false }) { Text("Annuler") } },
        )
    }
}

@Composable
private fun Banner(text: String, onClick: (() -> Unit)? = null) {
    Text(
        text,
        style = MaterialTheme.typography.bodySmall,
        color = MaterialTheme.colorScheme.onPrimaryContainer,
        modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 4.dp)
            .clip(RoundedCornerShape(10.dp)).background(MaterialTheme.colorScheme.primaryContainer)
            .let { if (onClick != null) it.clickable(onClick = onClick) else it }.padding(10.dp),
    )
}

@Composable
private fun NoteCard(n: Note, dark: Boolean, query: String, modifier: Modifier = Modifier, onClick: () -> Unit) {
    val bg = noteColor(n.color, dark) ?: MaterialTheme.colorScheme.surface
    val border = if (n.pinned) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.outline
    val hl = SpanStyle(background = MaterialTheme.colorScheme.primaryContainer, color = MaterialTheme.colorScheme.primary, fontWeight = FontWeight.Bold)
    Column(
        modifier.fillMaxWidth().clip(RoundedCornerShape(14.dp)).background(bg)
            .border(if (n.pinned) 2.dp else 1.dp, border, RoundedCornerShape(14.dp)).clickable(onClick = onClick).padding(14.dp),
        verticalArrangement = Arrangement.spacedBy(4.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            if (n.pinned) Icon(Icons.Default.PushPin, null, Modifier.size(16.dp), tint = MaterialTheme.colorScheme.primary)
            if (n.pinned) Spacer(Modifier.width(6.dp))
            Text(highlighted(n.title.ifBlank { "Sans titre" }, query, hl), fontWeight = FontWeight.Bold, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
        if (n.text.isNotBlank()) Text(highlighted(Highlight.preview(n.text, query), query, hl), maxLines = 5, overflow = TextOverflow.Ellipsis, style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant)
        val meta = buildList {
            if (n.permission != "owner") add(n.ownerName)
            if (n.id.startsWith("temp-")) add("pas encore envoyée")
            addAll(n.tags.take(3).map { "#$it" })
        }
        if (meta.isNotEmpty()) Text(meta.joinToString(" · "), style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
    }
}

/** Texte avec la recherche surlignée (fond corail doux). */
private fun highlighted(text: String, query: String, style: SpanStyle): AnnotatedString = buildAnnotatedString {
    append(text)
    if (query.isNotBlank()) Highlight.ranges(text, query).forEach { addStyle(style, it.first, it.last + 1) }
}
