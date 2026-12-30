package com.milan.losertracker;

import android.Manifest;
import android.content.SharedPreferences;
import android.os.Build;
import androidx.core.app.NotificationManagerCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.util.Arrays;

/** Lets the Settings screen read and change the food reminders. */
@CapacitorPlugin(
    name = "Reminders",
    permissions = { @Permission(strings = { Manifest.permission.POST_NOTIFICATIONS }, alias = "notifications") }
)
public class RemindersPlugin extends Plugin {

    @PluginMethod
    public void getConfig(PluginCall call) {
        SharedPreferences p = ReminderScheduler.prefs(getContext());
        JSObject out = new JSObject();
        out.put("enabled", p.getBoolean(ReminderScheduler.KEY_ENABLED, false));
        out.put("intervalMinutes", p.getInt(ReminderScheduler.KEY_INTERVAL, 120));
        out.put("startMinute", p.getInt(ReminderScheduler.KEY_START, 9 * 60));
        out.put("endMinute", p.getInt(ReminderScheduler.KEY_END, 22 * 60));
        out.put("sound", p.getString(ReminderScheduler.KEY_SOUND, "default"));
        out.put("nextAt", p.getLong("nextAt", 0));
        out.put("permitted", notificationsAllowed());
        call.resolve(out);
    }

    @PluginMethod
    public void setConfig(PluginCall call) {
        SharedPreferences p = ReminderScheduler.prefs(getContext());
        String sound = call.getString("sound", p.getString(ReminderScheduler.KEY_SOUND, "default"));
        if (!Arrays.asList(ReminderScheduler.SOUNDS).contains(sound)) sound = "default";
        p.edit()
            .putBoolean(ReminderScheduler.KEY_ENABLED, Boolean.TRUE.equals(call.getBoolean("enabled", false)))
            .putInt(ReminderScheduler.KEY_INTERVAL, Math.max(15, call.getInt("intervalMinutes", 120)))
            .putInt(ReminderScheduler.KEY_START, clampMinute(call.getInt("startMinute", 9 * 60)))
            .putInt(ReminderScheduler.KEY_END, clampMinute(call.getInt("endMinute", 22 * 60)))
            .putString(ReminderScheduler.KEY_SOUND, sound)
            .apply();
        ReminderScheduler.ensureChannels(getContext());
        ReminderScheduler.reschedule(getContext());
        getConfig(call);
    }

    /** Shows a reminder right now, to hear the chosen sound. */
    @PluginMethod
    public void test(PluginCall call) {
        ReminderScheduler.show(getContext());
        call.resolve();
    }

    @PluginMethod
    public void requestNotificationPermission(PluginCall call) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU || getPermissionState("notifications") == PermissionState.GRANTED) {
            JSObject out = new JSObject();
            out.put("permitted", notificationsAllowed());
            call.resolve(out);
            return;
        }
        requestPermissionForAlias("notifications", call, "permissionAnswered");
    }

    @PermissionCallback
    private void permissionAnswered(PluginCall call) {
        JSObject out = new JSObject();
        out.put("permitted", notificationsAllowed());
        call.resolve(out);
    }

    private boolean notificationsAllowed() {
        return NotificationManagerCompat.from(getContext()).areNotificationsEnabled();
    }

    private static int clampMinute(int minute) {
        return Math.max(0, Math.min(24 * 60 - 1, minute));
    }
}
