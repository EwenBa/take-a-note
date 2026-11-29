package fr.ewenbarot.takeanote.reminders

import android.Manifest
import android.app.AlarmManager
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import fr.ewenbarot.takeanote.MainActivity
import fr.ewenbarot.takeanote.R
import fr.ewenbarot.takeanote.data.Api
import fr.ewenbarot.takeanote.data.Reminder
import fr.ewenbarot.takeanote.data.Repository
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.serialization.builtins.ListSerializer
import java.time.Instant
import java.time.LocalDateTime
import java.time.ZoneId

/**
 * Rappels : stockés sur le serveur, mais programmés en alarmes LOCALES sur le téléphone.
 * Ils sonnent donc même sans réseau, sans Firebase ni service Google.
 */
object ReminderScheduler {
    const val CHANNEL = "reminders"
    private const val PREFS = "reminders"

    fun createChannel(context: Context) {
        val nm = context.getSystemService(NotificationManager::class.java)
        nm.createNotificationChannel(
            NotificationChannel(CHANNEL, "Rappels", NotificationManager.IMPORTANCE_HIGH).apply {
                description = "Rappels posés sur tes notes"
            },
        )
    }

    private fun pending(context: Context, r: Reminder, flags: Int = PendingIntent.FLAG_UPDATE_CURRENT): PendingIntent? {
        val intent = Intent(context, ReminderReceiver::class.java).apply {
            action = ReminderReceiver.ACTION_FIRE
            putExtra("id", r.id)
            putExtra("noteId", r.noteId)
            putExtra("title", r.noteTitle.ifBlank { "Note" })
            putExtra("task", r.taskLabel)
        }
        return PendingIntent.getBroadcast(context, r.id.hashCode(), intent, flags or PendingIntent.FLAG_IMMUTABLE)
    }

    /** Remplace toutes les alarmes programmées par celles de la dernière synchro. */
    fun scheduleAll(context: Context, reminders: List<Reminder>) {
        val am = context.getSystemService(AlarmManager::class.java)
        val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        val json = Api.json
        val previous = runCatching {
            json.decodeFromString(ListSerializer(Reminder.serializer()), prefs.getString("scheduled", "[]")!!)
        }.getOrDefault(emptyList())
        previous.forEach { r -> pending(context, r)?.let { am.cancel(it) } }

        val now = System.currentTimeMillis()
        val upcoming = reminders.filter { !it.done && runCatching { Instant.parse(it.dueAt).toEpochMilli() }.getOrDefault(0) > now - 60_000 }
        for (r in upcoming) {
            val at = maxOf(Instant.parse(r.dueAt).toEpochMilli(), now + 1_000)
            val pi = pending(context, r) ?: continue
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S || am.canScheduleExactAlarms()) {
                am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi)
            } else {
                am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi)
            }
        }
        prefs.edit().putString("scheduled", json.encodeToString(ListSerializer(Reminder.serializer()), upcoming)).apply()
    }

    fun rescheduleFromCache(context: Context) = scheduleAll(context, Repository.get(context).data.value.reminders)

    fun showNotification(context: Context, id: String, noteId: String, title: String, task: String?) {
        if (Build.VERSION.SDK_INT >= 33 &&
            ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
        ) return
        val open = PendingIntent.getActivity(
            context, noteId.hashCode(),
            Intent(context, MainActivity::class.java).putExtra(MainActivity.EXTRA_NOTE, noteId).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
        fun action(label: String, act: String, value: String?, code: Int) = NotificationCompat.Action(
            0, label,
            PendingIntent.getBroadcast(
                context, id.hashCode() * 10 + code,
                Intent(context, ReminderReceiver::class.java).setAction(act).putExtra("id", id).putExtra("value", value),
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
            ),
        )
        val notif = NotificationCompat.Builder(context, CHANNEL)
            .setSmallIcon(R.drawable.ic_notification)
            .setColor(0xFFE5553A.toInt())
            .setContentTitle(title)
            .setContentText(task?.let { "☐ $it" } ?: "Rappel")
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setCategory(NotificationCompat.CATEGORY_REMINDER)
            .setAutoCancel(true)
            .setContentIntent(open)
            .addAction(action("+10 min", ReminderReceiver.ACTION_SNOOZE, "10", 1))
            .addAction(action("+1 h", ReminderReceiver.ACTION_SNOOZE, "60", 2))
            .addAction(action("Demain", ReminderReceiver.ACTION_SNOOZE, "tomorrow", 3))
            .addAction(action("Fait", ReminderReceiver.ACTION_DONE, null, 4))
            .build()
        NotificationManagerCompat.from(context).notify(id.hashCode(), notif)
    }

    /** Report local immédiat (même hors-ligne) ; le serveur est prévenu dès que possible. */
    fun snoozeLocally(context: Context, id: String, value: String) {
        val r = Repository.get(context).data.value.reminders.firstOrNull { it.id == id } ?: return
        val due = if (value == "tomorrow") {
            LocalDateTime.now().plusDays(1).withHour(9).withMinute(0).atZone(ZoneId.systemDefault()).toInstant()
        } else {
            Instant.now().plusSeconds(value.toLong() * 60)
        }
        val am = context.getSystemService(AlarmManager::class.java)
        val pi = pending(context, r.copy(dueAt = due.toString())) ?: return
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S || am.canScheduleExactAlarms()) {
            am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, due.toEpochMilli(), pi)
        } else {
            am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, due.toEpochMilli(), pi)
        }
    }
}

class ReminderReceiver : BroadcastReceiver() {
    companion object {
        const val ACTION_FIRE = "fr.ewenbarot.takeanote.REMINDER_FIRE"
        const val ACTION_SNOOZE = "fr.ewenbarot.takeanote.REMINDER_SNOOZE"
        const val ACTION_DONE = "fr.ewenbarot.takeanote.REMINDER_DONE"
    }

    override fun onReceive(context: Context, intent: Intent) {
        val id = intent.getStringExtra("id") ?: return
        when (intent.action) {
            ACTION_FIRE -> ReminderScheduler.showNotification(
                context, id, intent.getStringExtra("noteId") ?: "", intent.getStringExtra("title") ?: "Note", intent.getStringExtra("task"),
            )
            ACTION_SNOOZE, ACTION_DONE -> {
                NotificationManagerCompat.from(context).cancel(id.hashCode())
                val value = intent.getStringExtra("value")
                if (intent.action == ACTION_SNOOZE && value != null) ReminderScheduler.snoozeLocally(context, id, value)
                val pendingResult = goAsync()
                CoroutineScope(Dispatchers.IO).launch {
                    try {
                        val repo = Repository.get(context)
                        val api = repo.api()
                        if (intent.action == ACTION_DONE) api.reminderAction(id, "done")
                        else api.reminderAction(id, "snooze", if (value == "tomorrow") value else value?.toIntOrNull())
                        repo.sync()
                    } catch (_: Exception) {
                        // Hors-ligne : le report local reste actif.
                    } finally {
                        pendingResult.finish()
                    }
                }
            }
        }
    }
}

class BootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        ReminderScheduler.rescheduleFromCache(context)
    }
}
