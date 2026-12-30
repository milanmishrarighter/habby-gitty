package com.milan.losertracker;

import android.app.AlarmManager;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.media.AudioAttributes;
import android.net.Uri;
import android.os.Build;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import java.util.Calendar;

/**
 * "Have you eaten something recently?" reminders.
 *
 * Settings live on the phone (SharedPreferences). Each reminder schedules the
 * next one with AlarmManager, skipping past the quiet hours, so nothing runs
 * in between and nothing is needed from the app once it's set. Android may
 * shift a reminder by a few minutes to save battery.
 *
 * Tapping a reminder opens RecordActivity, the same recording panel the voice
 * widget opens, already recording.
 */
public final class ReminderScheduler {
    static final String PREFS = "loser_reminders";
    static final String KEY_ENABLED = "enabled";
    static final String KEY_INTERVAL = "intervalMinutes";
    static final String KEY_START = "startMinute"; // minutes after midnight
    static final String KEY_END = "endMinute";
    static final String KEY_SOUND = "sound";       // silent | default | chime | ping

    static final String[] SOUNDS = { "silent", "default", "chime", "ping" };
    private static final int NOTIFICATION_ID = 7001;
    private static final int ALARM_REQUEST = 7002;

    private ReminderScheduler() {}

    static SharedPreferences prefs(Context context) {
        return context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    /** Cancels any pending reminder and, if reminders are on, sets the next one. */
    static void reschedule(Context context) {
        AlarmManager alarms = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        PendingIntent pending = alarmIntent(context);
        alarms.cancel(pending);
        SharedPreferences p = prefs(context);
        if (!p.getBoolean(KEY_ENABLED, false)) return;
        long next = nextTime(System.currentTimeMillis(), p);
        // Inexact on purpose: exact alarms need a special permission most phones deny.
        alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, next, pending);
        p.edit().putLong("nextAt", next).apply();
    }

    private static PendingIntent alarmIntent(Context context) {
        Intent intent = new Intent(context, ReminderReceiver.class).setAction(ReminderReceiver.ACTION_FIRE);
        return PendingIntent.getBroadcast(context, ALARM_REQUEST, intent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    private static int minuteOfDay(long millis) {
        Calendar c = Calendar.getInstance();
        c.setTimeInMillis(millis);
        return c.get(Calendar.HOUR_OF_DAY) * 60 + c.get(Calendar.MINUTE);
    }

    /** Whether a time falls inside the active hours (which may run past midnight). */
    static boolean inWindow(long millis, SharedPreferences p) {
        int start = p.getInt(KEY_START, 9 * 60);
        int end = p.getInt(KEY_END, 22 * 60);
        int m = minuteOfDay(millis);
        if (start == end) return true;
        return start < end ? (m >= start && m < end) : (m >= start || m < end);
    }

    /** One interval from now, or the next start of the active hours if that falls outside them. */
    static long nextTime(long now, SharedPreferences p) {
        long interval = Math.max(15, p.getInt(KEY_INTERVAL, 120)) * 60_000L;
        long candidate = now + interval;
        if (inWindow(candidate, p)) return candidate;
        // Walk forward to the next start of the window, minute by minute (at most two days).
        Calendar c = Calendar.getInstance();
        c.setTimeInMillis(candidate);
        c.set(Calendar.SECOND, 0);
        c.set(Calendar.MILLISECOND, 0);
        for (int i = 0; i < 2 * 24 * 60; i++) {
            c.add(Calendar.MINUTE, 1);
            if (inWindow(c.getTimeInMillis(), p)) return c.getTimeInMillis();
        }
        return candidate;
    }

    private static String channelId(String sound) {
        return "reminders_" + sound;
    }

    /** One channel per sound: on Android 8+ a channel's sound can't change after it's made. */
    static void ensureChannels(Context context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        AudioAttributes attrs = new AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_NOTIFICATION)
            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
            .build();
        for (String sound : SOUNDS) {
            NotificationChannel channel = new NotificationChannel(channelId(sound),
                "Food reminders (" + label(sound) + ")",
                sound.equals("silent") ? NotificationManager.IMPORTANCE_LOW : NotificationManager.IMPORTANCE_HIGH);
            channel.setDescription("Asks whether you've eaten something recently");
            if (sound.equals("silent")) {
                channel.setSound(null, null);
                channel.enableVibration(false);
            } else if (!sound.equals("default")) {
                channel.setSound(Uri.parse("android.resource://" + context.getPackageName() + "/raw/" + sound), attrs);
                channel.enableVibration(true);
            } else {
                channel.enableVibration(true);
            }
            manager.createNotificationChannel(channel);
        }
    }

    static String label(String sound) {
        switch (sound) {
            case "silent": return "silent";
            case "chime": return "chime";
            case "ping": return "ping";
            default: return "phone default";
        }
    }

    /** Posts the reminder now. */
    static void show(Context context) {
        ensureChannels(context);
        String sound = prefs(context).getString(KEY_SOUND, "default");
        Intent record = new Intent(context, RecordActivity.class)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_NO_ANIMATION);
        PendingIntent tap = PendingIntent.getActivity(context, NOTIFICATION_ID, record,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        NotificationCompat.Builder builder = new NotificationCompat.Builder(context, channelId(sound))
            .setSmallIcon(R.drawable.ic_stat_reminder)
            .setColor(0xFF8BE3A8)
            .setContentTitle("Eaten something recently?")
            .setContentText("Record it now.")
            .setContentIntent(tap)
            .setAutoCancel(true)
            .setCategory(NotificationCompat.CATEGORY_REMINDER)
            .setPriority(sound.equals("silent") ? NotificationCompat.PRIORITY_LOW : NotificationCompat.PRIORITY_HIGH);
        try {
            NotificationManagerCompat.from(context).notify(NOTIFICATION_ID, builder.build());
        } catch (SecurityException ignored) {
            // Notifications not allowed; the Settings screen asks for permission.
        }
    }
}
