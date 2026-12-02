package fr.ewenbarot.takeanote

import android.Manifest
import android.app.AlarmManager
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import androidx.activity.ComponentActivity
import androidx.activity.compose.BackHandler
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.togetherWith
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import fr.ewenbarot.takeanote.data.Repository
import fr.ewenbarot.takeanote.ui.LoginScreen
import fr.ewenbarot.takeanote.ui.NoteScreen
import fr.ewenbarot.takeanote.ui.NotesScreen
import fr.ewenbarot.takeanote.ui.TakeANoteTheme
import fr.ewenbarot.takeanote.ui.UpdateScreen

class MainActivity : ComponentActivity() {
    companion object {
        const val EXTRA_NOTE = "noteId"
        const val NEW_NOTE = "__new__"
    }

    /** Note ouverte (null = liste). */
    private var openNote by mutableStateOf<String?>(null)

    private val notifPermission = registerForActivityResult(ActivityResultContracts.RequestPermission()) {}

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        openNote = intent?.getStringExtra(EXTRA_NOTE)
        val repo = Repository.get(this)

        if (Build.VERSION.SDK_INT >= 33) notifPermission.launch(Manifest.permission.POST_NOTIFICATIONS)

        setContent {
            val data by repo.data.collectAsState()
            val loggedIn by repo.loggedIn.collectAsState()
            val update by repo.updateRequired.collectAsState()
            TakeANoteTheme(data.user?.theme ?: "auto") {
                App(repo, loggedIn, update != null)
            }
        }
    }

    /** Écran affiché : connexion, mise à jour, liste ou une note (sert de clé aux transitions). */
    private data class Screen(val loggedIn: Boolean, val updateRequired: Boolean, val note: String?)

    @Composable
    private fun App(repo: Repository, loggedIn: Boolean, updateRequired: Boolean) {
        // Transitions subtiles (fondu + léger glissement, ~220 ms). Compose suit le réglage
        // « supprimer les animations » du téléphone (échelle d'animation à 0) : elles disparaissent alors.
        AnimatedContent(
            targetState = Screen(loggedIn, updateRequired, openNote),
            transitionSpec = {
                val opening = targetState.note != null && initialState.note == null
                val closing = targetState.note == null && initialState.note != null
                val shift = if (opening) 24 else if (closing) -24 else 0
                (fadeIn(tween(220)) + slideInVertically(tween(220)) { shift }) togetherWith fadeOut(tween(150))
            },
            label = "screen",
        ) { screen ->
            when {
                !screen.loggedIn -> LoginScreen(repo)
                screen.updateRequired -> UpdateScreen(repo)
                screen.note != null -> {
                    BackHandler { openNote = null }
                    NoteScreen(repo, screen.note, onClose = { openNote = null })
                }
                else -> NotesScreen(
                    repo,
                    onOpen = { openNote = it },
                    onNew = { openNote = NEW_NOTE },
                    onExactAlarmHint = ::openExactAlarmSettings,
                    needsExactAlarm = needsExactAlarmPermission(),
                )
            }
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        intent.getStringExtra(EXTRA_NOTE)?.let { openNote = it }
    }

    override fun onResume() {
        super.onResume()
        val repo = Repository.get(this)
        // Retour au premier plan : synchro immédiate (modifications faites ailleurs).
        if (repo.token != null) fr.ewenbarot.takeanote.sync.SyncWorker.syncNow(this)
    }

    private fun needsExactAlarmPermission(): Boolean =
        Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && !getSystemService(AlarmManager::class.java).canScheduleExactAlarms()

    private fun openExactAlarmSettings() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            startActivity(Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM, Uri.parse("package:$packageName")))
        }
    }
}
