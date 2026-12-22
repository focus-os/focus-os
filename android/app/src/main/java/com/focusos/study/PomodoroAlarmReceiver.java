package com.focusos.study;

import android.Manifest;
import android.app.AlarmManager;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.media.AudioAttributes;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Build;

import androidx.annotation.NonNull;
import androidx.core.app.NotificationCompat;
import androidx.core.content.ContextCompat;

public class PomodoroAlarmReceiver extends BroadcastReceiver {
    public static final String CHANNEL_POMO_CHIME = "focus_pomo_chime";
    public static final String CHANNEL_POMO_SILENT = "focus_pomo_silent";
    public static final int ALARM_REQUEST_CODE = 2101;
    public static final int COMPLETE_NOTIFICATION_ID = 2102;

    public static final String EXTRA_CHIMES_ENABLED = "chimesEnabled";
    public static final String EXTRA_PHASE_LABEL = "phaseLabel";

    public static void ensureChannels(@NonNull Context ctx) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return;

        if (nm.getNotificationChannel(CHANNEL_POMO_CHIME) == null) {
            NotificationChannel chime = new NotificationChannel(
                    CHANNEL_POMO_CHIME,
                    "Pomodoro Chimes",
                    NotificationManager.IMPORTANCE_HIGH
            );
            chime.setDescription("Sound and vibration when a Pomodoro interval ends");
            Uri defaultSound = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION);
            AudioAttributes attrs = new AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_NOTIFICATION)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                    .build();
            chime.setSound(defaultSound, attrs);
            chime.enableVibration(true);
            chime.setVibrationPattern(new long[]{0, 220, 120, 220});
            nm.createNotificationChannel(chime);
        }

        if (nm.getNotificationChannel(CHANNEL_POMO_SILENT) == null) {
            NotificationChannel silent = new NotificationChannel(
                    CHANNEL_POMO_SILENT,
                    "Pomodoro Alerts (Silent)",
                    NotificationManager.IMPORTANCE_DEFAULT
            );
            silent.setDescription("Silent alert when Pomodoro chimes are turned off");
            silent.setSound(null, null);
            silent.enableVibration(false);
            nm.createNotificationChannel(silent);
        }
    }

    public static PendingIntent buildAlarmPendingIntent(@NonNull Context ctx, boolean chimesEnabled, @NonNull String phaseLabel) {
        Intent i = new Intent(ctx, PomodoroAlarmReceiver.class);
        i.putExtra(EXTRA_CHIMES_ENABLED, chimesEnabled);
        i.putExtra(EXTRA_PHASE_LABEL, phaseLabel);
        return PendingIntent.getBroadcast(
                ctx,
                ALARM_REQUEST_CODE,
                i,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
    }

    public static void scheduleAlarm(@NonNull Context ctx, long triggerAtMillis, boolean chimesEnabled, @NonNull String phaseLabel) {
        AlarmManager am = (AlarmManager) ctx.getSystemService(Context.ALARM_SERVICE);
        if (am == null || triggerAtMillis <= System.currentTimeMillis()) return;
        PendingIntent pi = buildAlarmPendingIntent(ctx, chimesEnabled, phaseLabel);
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                if (am.canScheduleExactAlarms()) {
                    am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAtMillis, pi);
                } else {
                    am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAtMillis, pi);
                }
            } else {
                am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAtMillis, pi);
            }
        } catch (SecurityException ignored) {
            am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAtMillis, pi);
        }
    }

    public static void cancelAlarm(@NonNull Context ctx) {
        AlarmManager am = (AlarmManager) ctx.getSystemService(Context.ALARM_SERVICE);
        if (am == null) return;
        PendingIntent pi = buildAlarmPendingIntent(ctx, true, "Focus Complete");
        am.cancel(pi);
    }

    @Override
    public void onReceive(Context context, Intent intent) {
        ensureChannels(context);
        boolean chimesEnabled = intent == null || intent.getBooleanExtra(EXTRA_CHIMES_ENABLED, true);
        String phaseLabel = (intent != null && intent.getStringExtra(EXTRA_PHASE_LABEL) != null)
                ? intent.getStringExtra(EXTRA_PHASE_LABEL)
                : "Focus Complete";

        FocusNativePlugin.restoreDndIfOwned(context);

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU
                && ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS)
                != PackageManager.PERMISSION_GRANTED) {
            return;
        }

        Intent openIntent = new Intent(context, MainActivity.class);
        openIntent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent contentIntent = PendingIntent.getActivity(
                context,
                200,
                openIntent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        String channelId = chimesEnabled ? CHANNEL_POMO_CHIME : CHANNEL_POMO_SILENT;
        NotificationCompat.Builder b = new NotificationCompat.Builder(context, channelId)
                .setSmallIcon(android.R.drawable.ic_lock_idle_alarm)
                .setContentTitle("Focus OS · " + phaseLabel)
                .setContentText(phaseLabel.toLowerCase().contains("break") ? "Ready to focus again" : "Time for a short break")
                .setContentIntent(contentIntent)
                .setAutoCancel(true)
                .setPriority(chimesEnabled ? NotificationCompat.PRIORITY_HIGH : NotificationCompat.PRIORITY_DEFAULT);

        if (!chimesEnabled) {
            b.setSilent(true);
            b.setSound(null);
            b.setVibrate(null);
        }

        NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm != null) {
            nm.notify(COMPLETE_NOTIFICATION_ID, b.build());
        }
    }
}
