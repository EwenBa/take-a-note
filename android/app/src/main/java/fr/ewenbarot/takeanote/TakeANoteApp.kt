package fr.ewenbarot.takeanote

import android.app.Application
import fr.ewenbarot.takeanote.data.Repository
import fr.ewenbarot.takeanote.reminders.ReminderScheduler
import fr.ewenbarot.takeanote.sync.SyncWorker

class TakeANoteApp : Application() {
    override fun onCreate() {
        super.onCreate()
        ReminderScheduler.createChannel(this)
        if (Repository.get(this).token != null) SyncWorker.schedulePeriodic(this)
    }
}
