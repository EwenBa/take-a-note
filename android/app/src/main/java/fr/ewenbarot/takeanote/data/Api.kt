package fr.ewenbarot.takeanote.data

import android.os.Build
import fr.ewenbarot.takeanote.BuildConfig
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.Response
import java.io.File
import java.util.concurrent.TimeUnit

class ApiException(val status: Int, message: String, val code: String? = null) : Exception(message)

/** Client de l'API Take a NOTE (jeton d'appareil en Bearer, version de l'appli en en-tête). */
class Api(private val baseUrl: String, private val token: String?) {
    companion object {
        val json = Json { ignoreUnknownKeys = true; explicitNulls = false; encodeDefaults = true }
        private val JSON_TYPE = "application/json; charset=utf-8".toMediaType()
        val client: OkHttpClient = OkHttpClient.Builder()
            .connectTimeout(8, TimeUnit.SECONDS)
            .readTimeout(30, TimeUnit.SECONDS)
            .build()

        fun normalize(url: String): String {
            var u = url.trim().trimEnd('/')
            if (!u.startsWith("http://") && !u.startsWith("https://")) u = "http://$u"
            return u
        }
    }

    private fun request(path: String): Request.Builder {
        val b = Request.Builder()
            .url(baseUrl + path)
            .header("X-App-Version", BuildConfig.VERSION_CODE.toString())
        if (token != null) b.header("Authorization", "Bearer $token")
        return b
    }

    private fun check(res: Response): String {
        val body = res.body?.string() ?: ""
        if (!res.isSuccessful) {
            val err = runCatching { json.decodeFromString(ErrorResponse.serializer(), body) }.getOrNull()
            throw ApiException(res.code, err?.error ?: "Erreur ${res.code}", err?.code)
        }
        return body
    }

    private suspend fun call(req: Request): String = withContext(Dispatchers.IO) {
        client.newCall(req).execute().use { check(it) }
    }

    private suspend fun send(method: String, path: String, body: JsonObject? = null): String {
        val rb = (body ?: JsonObject(emptyMap())).toString().toRequestBody(JSON_TYPE)
        return call(request(path).method(method, if (method == "GET") null else rb).build())
    }

    suspend fun login(username: String, password: String, totp: String?): LoginResponse {
        val body = buildJsonObject {
            put("username", username)
            put("password", password)
            if (!totp.isNullOrBlank()) put("totp", totp)
            put("device", buildJsonObject {
                put("name", "${Build.MANUFACTURER} ${Build.MODEL}".trim())
                put("appVersion", BuildConfig.VERSION_CODE)
            })
        }
        return json.decodeFromString(LoginResponse.serializer(), send("POST", "/api/auth/login", body))
    }

    suspend fun logout() = runCatching { send("POST", "/api/auth/logout") }

    suspend fun sync(): SyncPayload = json.decodeFromString(SyncPayload.serializer(), send("GET", "/api/sync"))

    suspend fun appVersion(): AppInfo = json.decodeFromString(AppInfo.serializer(), send("GET", "/api/app/version"))

    suspend fun createNote(title: String, html: String, folderId: String?): Note {
        val body = buildJsonObject {
            put("title", title)
            put("html", html)
            if (folderId != null) put("folderId", folderId)
        }
        return json.decodeFromString(NoteResponse.serializer(), send("POST", "/api/notes", body)).note
    }

    suspend fun updateNote(id: String, title: String?, html: String?, baseUpdatedAt: String?): Note {
        val body = buildJsonObject {
            if (title != null) put("title", title)
            if (html != null) put("html", html)
            if (baseUpdatedAt != null) put("baseUpdatedAt", baseUpdatedAt)
        }
        return json.decodeFromString(NoteResponse.serializer(), send("PATCH", "/api/notes/$id", body)).note
    }

    suspend fun patchNote(id: String, fields: Map<String, Any?>): Note {
        val body = JsonObject(fields.mapValues { (_, v) ->
            when (v) {
                null -> kotlinx.serialization.json.JsonNull
                is Boolean -> JsonPrimitive(v)
                is Number -> JsonPrimitive(v)
                else -> JsonPrimitive(v.toString())
            }
        })
        return json.decodeFromString(NoteResponse.serializer(), send("PATCH", "/api/notes/$id", body)).note
    }

    suspend fun trashNote(id: String) {
        send("DELETE", "/api/notes/$id")
    }

    suspend fun reminderAction(id: String, action: String, minutes: Any? = null) {
        val body = buildJsonObject {
            put("action", action)
            when (minutes) {
                is Int -> put("minutes", minutes)
                is String -> put("minutes", minutes)
            }
        }
        send("PATCH", "/api/reminders/$id", body)
    }

    suspend fun createReminder(noteId: String, dueAtIso: String, repeat: String, taskLabel: String?) {
        val body = buildJsonObject {
            put("noteId", noteId)
            put("dueAt", dueAtIso)
            put("repeat", repeat)
            if (taskLabel != null) put("taskLabel", taskLabel)
        }
        send("POST", "/api/reminders", body)
    }

    suspend fun deleteReminder(id: String) {
        send("DELETE", "/api/reminders/$id")
    }

    /** Envoie une image / pièce jointe (25 Mo max, exécutables refusés par le serveur). */
    suspend fun uploadFile(noteId: String, name: String, mime: String, bytes: ByteArray): UploadedFile {
        val body = okhttp3.MultipartBody.Builder().setType(okhttp3.MultipartBody.FORM)
            .addFormDataPart("noteId", noteId)
            .addFormDataPart("file", name, bytes.toRequestBody(mime.toMediaType()))
            .build()
        val res = call(request("/api/files").post(body).build())
        return json.decodeFromString(UploadResponse.serializer(), res).file
    }

    suspend fun createFolder(name: String, parentId: String?): Folder {
        val body = buildJsonObject {
            put("name", name)
            if (parentId != null) put("parentId", parentId)
        }
        return json.decodeFromString(FolderResponse.serializer(), send("POST", "/api/folders", body)).folder
    }

    suspend fun patchColor(id: String, color: String?): Note {
        val body = buildJsonObject { put("color", color) }
        return json.decodeFromString(NoteResponse.serializer(), send("PATCH", "/api/notes/$id", body)).note
    }

    /** Télécharge l'APK servi par le serveur (mise à jour obligatoire). */
    suspend fun downloadApk(target: File, onProgress: (Float) -> Unit) = withContext(Dispatchers.IO) {
        client.newCall(request("/api/app/apk").get().build()).execute().use { res ->
            if (!res.isSuccessful) throw ApiException(res.code, "Téléchargement impossible (${res.code})")
            val body = res.body ?: throw ApiException(500, "Réponse vide")
            val total = body.contentLength().takeIf { it > 0 } ?: -1L
            target.parentFile?.mkdirs()
            target.outputStream().use { out ->
                val input = body.byteStream()
                val buf = ByteArray(64 * 1024)
                var read = 0L
                while (true) {
                    val n = input.read(buf)
                    if (n < 0) break
                    out.write(buf, 0, n)
                    read += n
                    if (total > 0) onProgress(read.toFloat() / total)
                }
            }
        }
    }

    fun fileUrl(path: String): String = if (path.startsWith("http")) path else baseUrl + path
    fun authHeader(): String? = token?.let { "Bearer $it" }
}
