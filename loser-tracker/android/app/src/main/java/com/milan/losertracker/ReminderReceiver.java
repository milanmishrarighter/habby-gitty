package com.milan.losertracker;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** Fires a reminder when its alarm goes off, then sets the next one. */
public class ReminderReceiver extends BroadcastReceiver {
    static final String ACTION_FIRE = "com.milan.losertracker.REMINDER";

    @Override
    public void onReceive(Context context, Intent intent) {
        if (ACTION_FIRE.equals(intent.getAction())
            && ReminderScheduler.prefs(context).getBoolean(ReminderScheduler.KEY_ENABLED, false)
            && ReminderScheduler.inWindow(System.currentTimeMillis(), ReminderScheduler.prefs(context))) {
            ReminderScheduler.show(context);
        }
        ReminderScheduler.reschedule(context);
    }
}
