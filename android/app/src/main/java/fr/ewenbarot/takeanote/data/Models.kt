package fr.ewenbarot.takeanote.data

import kotlinx.serialization.Serializable

@Serializable
data class Note(
    val id: String,
    val ownerId: String = "",
    val ownerName: String = "",
    val folderId: String? = null,
    val title: String = "",
    val html: String = "",
    val text: String = "",
    val color: String? = null,
    val pinned: Boolean = false,
    val createdAt: String = "",
    val updatedAt: String = "",
    val deletedAt: String? = null,
    val permission: String = "owner",
    val tags: List<String> = emptyList(),
    val shared: Boolean = false,
) {
    val canEdit: Boolean get() = permission != "read"
}

@Serializable
data class Folder(
    val id: String,
    val name: String,
    val parentId: String? = null,
    val ownerId: String = "",
    val ownerName: String = "",
    val permission: String = "owner",
    val shared: Boolean = false,
)

@Serializable
data class Reminder(
    val id: String,
    val noteId: String,
    val noteTitle: String = "",
    val taskLabel: String? = null,
    val dueAt: String,
    val repeat: String = "none",
    val done: Boolean = false,
)

@Serializable
data class SyncUser(val id: String, val username: String, val displayName: String, val theme: String = "auto")

@Serializable
data class AppInfo(val versionCode: Int = 0, val versionName: String = "", val available: Boolean = false)

@Serializable
data class SyncPayload(
    val serverTime: String = "",
    val user: SyncUser? = null,
    val app: AppInfo = AppInfo(),
    val notes: List<Note> = emptyList(),
    val folders: List<Folder> = emptyList(),
    val reminders: List<Reminder> = emptyList(),
)

/** Modification faite hors-ligne, rejouée à la prochaine synchro. */
@Serializable
data class PendingOp(
    val kind: String, // "create" | "update" | "trash"
    val noteId: String, // id local (temp-…) pour une création
    val title: String? = null,
    val html: String? = null,
    val folderId: String? = null,
    val baseUpdatedAt: String? = null,
    val createdAt: Long = System.currentTimeMillis(),
)

@Serializable
data class LoginUser(val id: String, val username: String, val display_name: String)

@Serializable
data class LoginResponse(val user: LoginUser, val token: String)

@Serializable
data class NoteResponse(val note: Note)

@Serializable
data class FolderResponse(val folder: Folder)

@Serializable
data class UploadedFile(val id: String, val name: String, val mime: String = "", val size: Long = 0, val url: String, val isImage: Boolean = false)

@Serializable
data class UploadResponse(val file: UploadedFile)

@Serializable
data class ErrorResponse(val error: String = "Erreur", val code: String? = null)
