package com.focusos.study;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.IBinder;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;
import androidx.core.app.NotificationCompat;
import androidx.core.app.ServiceCompat;

public class FocusTimerService extends Service {
    public static final String CHANNEL_TIMER_ONGOING = "focus_timer_ongoing";
    public static final int NOTIFICATION_ID = 2001;

    public static final String ACTION_START = "com.focusos.study.timer.START";
    public static final String ACTION_PAUSE = "com.focusos.study.timer.PAUSE";
    public static final String ACTION_RESUME = "com.focusos.study.timer.RESUME";
    public static final String ACTION_STOP = "com.focusos.study.timer.STOP";

    public static final String EXTRA_SUBJECT = "subject";
    public static final String EXTRA_MODE_LABEL = "modeLabel";
    public static final String EXTRA_IS_POMODORO = "isPomodoro";
    public static final String EXTRA_BASE_EPOCH_MS = "baseEpochMs";
    public static final String EXTRA_FROZEN_TEXT = "frozenText";
    public static final String EXTRA_FROM_USER_NOTIF = "fromUserNotif";

    public static final String PREFS_NAME = "focus_os_native_prefs";
    public static final String KEY_PENDING_TIMER_ACTION = "pendingTimerAction";
    public static final String KEY_PENDING_TIMER_ACTION_AT = "pendingTimerActionAt";

    public interface TimerActionListener {
        void onTimerAction(@NonNull String action);
    }

    private static volatile TimerActionListener actionListener;

    private String subject = "Study Session";
    private String modeLabel = "Stopwatch";
    private boolean isPomodoro = false;
    private long baseEpochMs = 0L;
    private boolean isPaused = false;
    private String frozenText = "Paused";

    public static void setTimerActionListener(@Nullable TimerActionListener listener) {
        actionListener = listener;
    }

    public static void ensureChannel(@NonNull Context ctx) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return;
        if (nm.getNotificationChannel(CHANNEL_TIMER_ONGOING) != null) return;

        NotificationChannel ch = new NotificationChannel(
                CHANNEL_TIMER_ONGOING,
                "Study Timer",
                NotificationManager.IMPORTANCE_LOW
        );
        ch.setDescription("Live Focus OS study timer chronometer");
        ch.setSound(null, null);
        ch.enableVibration(false);
        ch.setShowBadge(false);
        nm.createNotificationChannel(ch);
    }

    private void recordAndEmitAction(@NonNull String action) {
        SharedPreferences prefs = getSharedPreferences(PREFS_NAME, MODE_PRIVATE);
        prefs.edit()
                .putString(KEY_PENDING_TIMER_ACTION, action)
                .putLong(KEY_PENDING_TIMER_ACTION_AT, System.currentTimeMillis())
                .apply();
        TimerActionListener l = actionListener;
        if (l != null) {
            l.onTimerAction(action);
        }
    }

    private PendingIntent makeServiceActionIntent(int reqCode, @NonNull String action) {
        Intent i = new Intent(this, FocusTimerService.class);
        i.setAction(action);
        i.putExtra(EXTRA_FROM_USER_NOTIF, true);
        return PendingIntent.getService(
                this,
                reqCode,
                i,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
    }

    private Notification buildNotification() {
        ensureChannel(this);

        Intent openIntent = new Intent(this, MainActivity.class);
        openIntent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent contentIntent = PendingIntent.getActivity(
                this,
                100,
                openIntent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        NotificationCompat.Builder b = new NotificationCompat.Builder(this, CHANNEL_TIMER_ONGOING)
                .setSmallIcon(android.R.drawable.ic_lock_idle_alarm)
                .setContentTitle(subject + " · " + modeLabel)
                .setContentIntent(contentIntent)
                .setOngoing(true)
                .setOnlyAlertOnce(true)
                .setSilent(true)
                .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
                .setPriority(NotificationCompat.PRIORITY_LOW)
                .setCategory(NotificationCompat.CATEGORY_PROGRESS);

        if (isPaused) {
            b.setUsesChronometer(false);
            b.setContentText(frozenText != null && !frozenText.isEmpty() ? frozenText : "Paused");
            b.addAction(0, "Resume", makeServiceActionIntent(102, ACTION_RESUME));
        } else {
            long whenMs = baseEpochMs > 0L ? baseEpochMs : System.currentTimeMillis();
            b.setWhen(whenMs);
            b.setShowWhen(true);
            b.setUsesChronometer(true);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                b.setChronometerCountDown(isPomodoro);
            }
            b.setContentText(isPomodoro ? "Pomodoro running" : "Focusing");
            b.addAction(0, "Pause", makeServiceActionIntent(101, ACTION_PAUSE));
        }
        b.addAction(0, "Stop", makeServiceActionIntent(103, ACTION_STOP));
        return b.build();
    }

    private void showForegroundNotification() {
        Notification notif = buildNotification();
        int fgType = Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE
                ? ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE
                : 0;
        ServiceCompat.startForeground(this, NOTIFICATION_ID, notif, fgType);
    }

    @Override
    public int onStartCommand(@Nullable Intent intent, int flags, int startId) {
        String action = intent != null && intent.getAction() != null ? intent.getAction() : ACTION_START;
        boolean fromUserNotif = intent != null && intent.getBooleanExtra(EXTRA_FROM_USER_NOTIF, false);

        if (ACTION_START.equals(action) || ACTION_RESUME.equals(action)) {
            if (intent != null) {
                String s = intent.getStringExtra(EXTRA_SUBJECT);
                if (s != null && !s.isEmpty()) subject = s;
                String m = intent.getStringExtra(EXTRA_MODE_LABEL);
                if (m != null && !m.isEmpty()) modeLabel = m;
                if (intent.hasExtra(EXTRA_IS_POMODORO)) {
                    isPomodoro = intent.getBooleanExtra(EXTRA_IS_POMODORO, false);
                }
                long bMs = intent.getLongExtra(EXTRA_BASE_EPOCH_MS, 0L);
                if (bMs > 0L) baseEpochMs = bMs;
                else if (ACTION_RESUME.equals(action) && fromUserNotif) {
                    baseEpochMs = System.currentTimeMillis();
                }
            }
            isPaused = false;
            showForegroundNotification();
            if (ACTION_RESUME.equals(action) && fromUserNotif) {
                recordAndEmitAction("resume");
            }
            return START_NOT_STICKY;
        }

        if (ACTION_PAUSE.equals(action)) {
            isPaused = true;
            if (intent != null) {
                String ft = intent.getStringExtra(EXTRA_FROZEN_TEXT);
                if (ft != null && !ft.isEmpty()) frozenText = ft;
            }
            PomodoroAlarmReceiver.cancelAlarm(this);
            FocusNativePlugin.restoreDndIfOwned(this);
            showForegroundNotification();
            if (fromUserNotif) {
                recordAndEmitAction("pause");
            }
            return START_NOT_STICKY;
        }

        if (ACTION_STOP.equals(action)) {
            PomodoroAlarmReceiver.cancelAlarm(this);
            FocusNativePlugin.restoreDndIfOwned(this);
            if (fromUserNotif) {
                recordAndEmitAction("stop");
            }
            ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE);
            stopSelf();
            return START_NOT_STICKY;
        }

        return START_NOT_STICKY;
    }

    @Override
    public void onDestroy() {
        FocusNativePlugin.restoreDndIfOwned(this);
        super.onDestroy();
    }

    @Nullable
    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
