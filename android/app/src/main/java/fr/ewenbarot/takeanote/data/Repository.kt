package fr.ewenbarot.takeanote.data

import android.content.Context
import android.content.SharedPreferences
import fr.ewenbarot.takeanote.BuildConfig
import fr.ewenbarot.takeanote.reminders.ReminderScheduler
import fr.ewenbarot.takeanote.sync.SyncWorker
import fr.ewenbarot.takeanote.widget.WidgetUpdater
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.serialization.builtins.ListSerializer
import java.io.File
import java.io.IOException
import java.time.Instant
import java.util.UUID

/**
 * Source de vérité de l'appli : cache local (dernière synchro) + file d'attente des modifications hors-ligne.
 * Les écrans, les widgets et les rappels lisent tous ce cache.
 */
class Repository private constructor(private val context: Context) {
    companion object {
        @Volatile private var instance: Repository? = null
        fun get(context: Context): Repository =
            instance ?: synchronized(this) { instance ?: Repository(context.applicationContext).also { instance = it } }
        const val DEFAULT_SERVER = "http://192.168.1.20:3000"
    }

    enum class SyncState { IDLE, SYNCING, OFFLINE, ERROR }

    private val prefs: SharedPreferences = context.getSharedPreferences("take_a_note", Context.MODE_PRIVATE)
    private val cacheFile = File(context.filesDir, "cache.json")
    private val pendingFile = File(context.filesDir, "pending.json")
    private val mutex = Mutex()
    private val json = Api.json

    private val _data = MutableStateFlow(loadCache())
    val data: StateFlow<SyncPayload> = _data

    private val _state = MutableStateFlow(SyncState.IDLE)
    val state: StateFlow<SyncState> = _state

    private val _message = MutableStateFlow<String?>(null)
    val message: StateFlow<String?> = _message

    /** Version imposée par le serveur quand l'appli est trop ancienne (MAJ obligatoire). */
    private val _updateRequired = MutableStateFlow<AppInfo?>(null)
    val updateRequired: StateFlow<AppInfo?> = _updateRequired

    private val _loggedIn = MutableStateFlow(token != null)
    val loggedIn: StateFlow<Boolean> = _loggedIn

    val serverUrl: String get() = prefs.getString("server", null) ?: DEFAULT_SERVER
    val token: String? get() = prefs.getString("token", null)
    val userName: String get() = prefs.getString("user", "") ?: ""
    val theme: String get() = _data.value.user?.theme ?: "auto"

    fun api() = Api(serverUrl, token)

    // ---------- Connexion ----------

    suspend fun login(server: String, username: String, password: String, totp: String?) {
        val url = Api.normalize(server)
        val res = Api(url, null).login(username, password, totp)
        prefs.edit().putString("server", url).putString("token", res.token).putString("user", res.user.display_name).apply()
        _loggedIn.value = true
        sync()
        SyncWorker.schedulePeriodic(context)
    }

    suspend fun logout() {
        api().logout()
        prefs.edit().remove("token").apply()
        cacheFile.delete()
        pendingFile.delete()
        _data.value = SyncPayload()
        _loggedIn.value = false
        ReminderScheduler.scheduleAll(context, emptyList())
        WidgetUpdater.updateAll(context)
    }

    // ---------- Cache ----------

    private fun loadCache(): SyncPayload = runCatching {
        json.decodeFromString(SyncPayload.serializer(), cacheFile.readText())
    }.getOrDefault(SyncPayload())

    private fun saveCache(p: SyncPayload) {
        cacheFile.writeText(json.encodeToString(SyncPayload.serializer(), p))
        _data.value = p
    }

    private fun loadPending(): MutableList<PendingOp> = runCatching {
        json.decodeFromString(ListSerializer(PendingOp.serializer()), pendingFile.readText()).toMutableList()
    }.getOrDefault(mutableListOf())

    private fun savePending(ops: List<PendingOp>) {
        pendingFile.writeText(json.encodeToString(ListSerializer(PendingOp.serializer()), ops))
    }

    fun pendingCount(): Int = loadPending().size

    /** Une note créée hors-ligne change d'identifiant après envoi au serveur. */
    fun resolveId(id: String): String = prefs.getString("alias_$id", null) ?: id

    fun note(id: String): Note? {
        val real = resolveId(id)
        return _data.value.notes.firstOrNull { it.id == real }
    }

    // ---------- Synchro ----------

    /** Rejoue les modifications locales puis récupère l'état complet du serveur. */
    suspend fun sync(): Boolean = mutex.withLock {
        if (token == null) return false
        _state.value = SyncState.SYNCING
        val api = api()
        try {
            flushPending(api)
            val fresh = api.sync()
            val merged = applyPending(fresh, loadPending())
            saveCache(merged)
            prefs.edit().putLong("lastSync", System.currentTimeMillis()).apply()
            _updateRequired.value = if (fresh.app.available && fresh.app.versionCode > BuildConfig.VERSION_CODE) fresh.app else null
            _state.value = SyncState.IDLE
            _message.value = null
            ReminderScheduler.scheduleAll(context, merged.reminders)
            WidgetUpdater.updateAll(context)
            return true
        } catch (e: ApiException) {
            when (e.status) {
                401 -> {
                    prefs.edit().remove("token").apply()
                    _loggedIn.value = false
                    _message.value = "Session expirée ou appareil révoqué : reconnecte-toi."
                }
                426 -> _updateRequired.value = runCatching { api.appVersion() }.getOrDefault(AppInfo(0, "nouvelle", true))
                else -> _message.value = e.message
            }
            _state.value = SyncState.ERROR
            return false
        } catch (e: IOException) {
            _state.value = SyncState.OFFLINE
            return false
        }
    }

    private suspend fun flushPending(api: Api) {
        var ops = loadPending()
        val idMap = mutableMapOf<String, String>()
        while (ops.isNotEmpty()) {
            val op = ops.first()
            val id = idMap[op.noteId] ?: op.noteId
            try {
                when (op.kind) {
                    "create" -> {
                        val real = api.createNote(op.title ?: "", op.html ?: "", op.folderId).id
                        idMap[op.noteId] = real
                        prefs.edit().putString("alias_${op.noteId}", real).apply()
                    }
                    "update" -> if (!id.startsWith("temp-")) api.updateNote(id, op.title, op.html, op.baseUpdatedAt)
                    "trash" -> if (!id.startsWith("temp-")) api.trashNote(id)
                }
            } catch (e: ApiException) {
                // Note supprimée ou droits retirés entre-temps : on abandonne cette modification.
                if (e.status != 404 && e.status != 403 && e.status != 400) throw e
            }
            ops = ops.drop(1).map { if (idMap.containsKey(it.noteId)) it.copy(noteId = idMap.getValue(it.noteId)) else it }.toMutableList()
            savePending(ops)
        }
    }

    /** Réapplique sur l'état serveur les modifications pas encore envoyées (affichage cohérent hors-ligne). */
    private fun applyPending(base: SyncPayload, ops: List<PendingOp>): SyncPayload {
        var notes = base.notes
        for (op in ops) {
            notes = when (op.kind) {
                "create" -> listOf(
                    Note(
                        id = op.noteId, title = op.title ?: "", html = op.html ?: "", text = HtmlBlocks.toText(op.html ?: ""),
                        folderId = op.folderId, updatedAt = Instant.now().toString(), ownerName = userName,
                        ownerId = base.user?.id ?: "",
                    ),
                ) + notes
                "update" -> notes.map {
                    if (it.id != op.noteId) it
                    else it.copy(
                        title = op.title ?: it.title,
                        html = op.html ?: it.html,
                        text = if (op.html != null) HtmlBlocks.toText(op.html) else it.text,
                        // Heure locale de la modification : le widget « Dernière note » la suit tout de suite.
                        // (La base envoyée au serveur reste celle de la 1re modification en attente, cf. enqueue.)
                        updatedAt = Instant.ofEpochMilli(op.createdAt).toString(),
                    )
                }
                "trash" -> notes.filterNot { it.id == op.noteId }
                else -> notes
            }
        }
        return base.copy(notes = notes)
    }

    private suspend fun enqueue(op: PendingOp) {
        mutex.withLock {
            val ops = loadPending()
            // Plusieurs modifications d'une même note se fusionnent (on garde la base d'origine pour l'historique).
            val idx = ops.indexOfLast { it.noteId == op.noteId && it.kind == op.kind && op.kind == "update" }
            if (idx >= 0) {
                val prev = ops[idx]
                ops[idx] = prev.copy(title = op.title ?: prev.title, html = op.html ?: prev.html)
            } else {
                val createIdx = ops.indexOfLast { it.noteId == op.noteId && it.kind == "create" }
                if (op.kind == "update" && createIdx >= 0) {
                    val prev = ops[createIdx]
                    ops[createIdx] = prev.copy(title = op.title ?: prev.title, html = op.html ?: prev.html)
                } else {
                    ops += op
                }
            }
            savePending(ops)
            saveCache(applyPending(_data.value, listOf(op)))
        }
        WidgetUpdater.updateAll(context)
        SyncWorker.syncNow(context)
    }

    // ---------- Modifications ----------

    suspend fun createNote(title: String, html: String, folderId: String? = null): String {
        val id = "temp-" + UUID.randomUUID()
        enqueue(PendingOp(kind = "create", noteId = id, title = title, html = html, folderId = folderId))
        return id
    }

    suspend fun saveNote(id: String, title: String?, html: String?) {
        val real = resolveId(id)
        val base = note(real)?.updatedAt?.takeUnless { real.startsWith("temp-") }
        enqueue(PendingOp(kind = "update", noteId = real, title = title, html = html, baseUpdatedAt = base))
    }

    suspend fun toggleTask(noteId: String, index: Int) {
        val note = note(noteId) ?: return
        if (!note.canEdit) return
        saveNote(note.id, null, HtmlBlocks.toggleTask(note.html, index))
    }

    suspend fun trash(noteId: String) {
        enqueue(PendingOp(kind = "trash", noteId = resolveId(noteId)))
    }

    /** Envoie un fichier pour une note (connexion requise). Une note créée hors-ligne est d'abord envoyée. */
    suspend fun upload(noteId: String, name: String, mime: String, bytes: ByteArray): UploadedFile {
        var id = resolveId(noteId)
        if (id.startsWith("temp-")) {
            sync()
            id = resolveId(noteId)
            if (id.startsWith("temp-")) throw IOException("Connexion au serveur requise")
        }
        return api().uploadFile(id, name, mime, bytes)
    }

    suspend fun setColor(noteId: String, color: String?) {
        api().patchColor(resolveId(noteId), color)
        sync()
    }

    /** Range une note dans un de mes dossiers (null = aucun dossier). Connexion requise. */
    suspend fun moveNote(noteId: String, folderId: String?) {
        var id = resolveId(noteId)
        if (id.startsWith("temp-")) {
            sync()
            id = resolveId(noteId)
            if (id.startsWith("temp-")) throw IOException("Connexion au serveur requise")
        }
        api().patchNote(id, mapOf("folderId" to folderId))
        sync()
    }

    /** Crée un dossier à moi (à la racine ou dans un de mes dossiers). Connexion requise. */
    suspend fun createFolder(name: String, parentId: String? = null): Folder {
        val folder = api().createFolder(name, parentId)
        sync()
        return folder
    }

    /** Ma dernière note modifiée (sur le web ou le téléphone) — widget « Dernière note ». */
    fun lastNote(): Note? {
        val d = _data.value
        val me = d.user?.id
        return d.notes.filter { me == null || it.ownerId == me || it.ownerId.isEmpty() }.maxByOrNull { it.updatedAt }
    }

    suspend fun setPinned(noteId: String, pinned: Boolean) {
        api().patchNote(noteId, mapOf("pinned" to pinned))
        sync()
    }

    // ---------- Rappels ----------

    suspend fun addReminder(noteId: String, dueAtIso: String, repeat: String, taskLabel: String?) {
        api().createReminder(noteId, dueAtIso, repeat, taskLabel)
        sync()
    }

    suspend fun deleteReminder(id: String) {
        api().deleteReminder(id)
        sync()
    }

    // ---------- Widgets ----------

    fun setWidgetTarget(appWidgetId: Int, target: String) = prefs.edit().putString("widget_$appWidgetId", target).apply()
    fun widgetTarget(appWidgetId: Int): String? = prefs.getString("widget_$appWidgetId", null)

    fun clearMessage() {
        _message.value = null
    }
}
