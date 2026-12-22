package com.focusos.study;

import android.Manifest;
import android.app.Activity;
import android.app.NotificationManager;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import android.provider.Settings;
import android.util.Base64;

import androidx.annotation.NonNull;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import androidx.core.content.FileProvider;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;

@CapacitorPlugin(name = "FocusNative")
public class FocusNativePlugin extends Plugin {
    private static final int REQ_POST_NOTIFICATIONS = 1043;
    private static final String KEY_DND_OWNED = "dndActiveByFocusOS";
    private static final String KEY_DND_PREV_FILTER = "dndPrevInterruptionFilter";

    public static synchronized void restoreDndIfOwned(@NonNull Context ctx) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) return;
        SharedPreferences prefs = ctx.getSharedPreferences(FocusTimerService.PREFS_NAME, Context.MODE_PRIVATE);
        if (!prefs.getBoolean(KEY_DND_OWNED, false)) return;

        NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm != null && nm.isNotificationPolicyAccessGranted()) {
            int prev = prefs.getInt(KEY_DND_PREV_FILTER, NotificationManager.INTERRUPTION_FILTER_ALL);
            try {
                nm.setInterruptionFilter(prev);
            } catch (SecurityException ignored) {
            }
        }
        prefs.edit().putBoolean(KEY_DND_OWNED, false).apply();
    }

    public static synchronized boolean enableDndAndSavePrev(@NonNull Context ctx) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) return false;
        NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null || !nm.isNotificationPolicyAccessGranted()) return false;

        SharedPreferences prefs = ctx.getSharedPreferences(FocusTimerService.PREFS_NAME, Context.MODE_PRIVATE);
        if (!prefs.getBoolean(KEY_DND_OWNED, false)) {
            prefs.edit()
                    .putInt(KEY_DND_PREV_FILTER, nm.getCurrentInterruptionFilter())
                    .putBoolean(KEY_DND_OWNED, true)
                    .apply();
        }
        try {
            nm.setInterruptionFilter(NotificationManager.INTERRUPTION_FILTER_PRIORITY);
            return true;
        } catch (SecurityException ignored) {
            return false;
        }
    }

    @Override
    public void load() {
        super.load();
        FocusTimerService.ensureChannel(getContext());
        PomodoroAlarmReceiver.ensureChannels(getContext());
        FocusTimerService.setTimerActionListener(action -> {
            JSObject payload = new JSObject();
            payload.put("action", action);
            notifyListeners("timerAction", payload);
        });
    }

    @Override
    protected void handleOnDestroy() {
        FocusTimerService.setTimerActionListener(null);
        super.handleOnDestroy();
    }

    private void requestNotificationsIfNeeded() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) return;
        Activity activity = getActivity();
        if (activity == null) return;
        if (ContextCompat.checkSelfPermission(activity, Manifest.permission.POST_NOTIFICATIONS)
                != PackageManager.PERMISSION_GRANTED) {
            try {
                ActivityCompat.requestPermissions(
                        activity,
                        new String[]{Manifest.permission.POST_NOTIFICATIONS},
                        REQ_POST_NOTIFICATIONS
                );
            } catch (Exception ignored) {
            }
        }
    }

    @PluginMethod
    public void startTimer(PluginCall call) {
        Context ctx = getContext().getApplicationContext();
        requestNotificationsIfNeeded();

        String subject = call.getString("subject", "Study Session");
        String modeLabel = call.getString("modeLabel", "Stopwatch");
        boolean isPomodoro = Boolean.TRUE.equals(call.getBoolean("isPomodoro", false));
        long baseEpochMs = call.getLong("baseEpochMs", System.currentTimeMillis());
        boolean dndEnabled = Boolean.TRUE.equals(call.getBoolean("dndEnabled", false));
        boolean chimesEnabled = !Boolean.FALSE.equals(call.getBoolean("chimesEnabled", true));
        long triggerAtMillis = call.getLong("triggerAtMillis", 0L);
        String phaseLabel = call.getString("phaseLabel", "Focus Complete");

        if (dndEnabled) {
            enableDndAndSavePrev(ctx);
        }

        if (isPomodoro && triggerAtMillis > System.currentTimeMillis()) {
            PomodoroAlarmReceiver.scheduleAlarm(ctx, triggerAtMillis, chimesEnabled, phaseLabel);
        } else {
            PomodoroAlarmReceiver.cancelAlarm(ctx);
        }

        Intent i = new Intent(ctx, FocusTimerService.class);
        i.setAction(FocusTimerService.ACTION_START);
        i.putExtra(FocusTimerService.EXTRA_SUBJECT, subject);
        i.putExtra(FocusTimerService.EXTRA_MODE_LABEL, modeLabel);
        i.putExtra(FocusTimerService.EXTRA_IS_POMODORO, isPomodoro);
        i.putExtra(FocusTimerService.EXTRA_BASE_EPOCH_MS, baseEpochMs);
        ContextCompat.startForegroundService(ctx, i);

        call.resolve(new JSObject().put("started", true));
    }

    @PluginMethod
    public void pauseTimer(PluginCall call) {
        Context ctx = getContext().getApplicationContext();
        String frozenText = call.getString("frozenText", "Paused");
        PomodoroAlarmReceiver.cancelAlarm(ctx);
        restoreDndIfOwned(ctx);

        Intent i = new Intent(ctx, FocusTimerService.class);
        i.setAction(FocusTimerService.ACTION_PAUSE);
        i.putExtra(FocusTimerService.EXTRA_FROZEN_TEXT, frozenText);
        i.putExtra(FocusTimerService.EXTRA_FROM_USER_NOTIF, false);
        try {
            ctx.startService(i);
        } catch (Exception ignored) {
        }
        call.resolve();
    }

    @PluginMethod
    public void stopTimer(PluginCall call) {
        Context ctx = getContext().getApplicationContext();
        PomodoroAlarmReceiver.cancelAlarm(ctx);
        restoreDndIfOwned(ctx);
        Intent i = new Intent(ctx, FocusTimerService.class);
        i.setAction(FocusTimerService.ACTION_STOP);
        try {
            ctx.stopService(i);
        } catch (Exception ignored) {
        }
        call.resolve();
    }

    @PluginMethod
    public void schedulePomodoroAlarm(PluginCall call) {
        long triggerAtMillis = call.getLong("triggerAtMillis", 0L);
        boolean chimesEnabled = !Boolean.FALSE.equals(call.getBoolean("chimesEnabled", true));
        String phaseLabel = call.getString("phaseLabel", "Focus Complete");
        PomodoroAlarmReceiver.scheduleAlarm(getContext().getApplicationContext(), triggerAtMillis, chimesEnabled, phaseLabel);
        call.resolve();
    }

    @PluginMethod
    public void cancelPomodoroAlarm(PluginCall call) {
        PomodoroAlarmReceiver.cancelAlarm(getContext().getApplicationContext());
        call.resolve();
    }

    @PluginMethod
    public void getDndStatus(PluginCall call) {
        Context ctx = getContext().getApplicationContext();
        NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
        boolean granted = Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && nm != null && nm.isNotificationPolicyAccessGranted();
        int filter = Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && nm != null ? nm.getCurrentInterruptionFilter() : 0;
        SharedPreferences prefs = ctx.getSharedPreferences(FocusTimerService.PREFS_NAME, Context.MODE_PRIVATE);
        JSObject ret = new JSObject();
        ret.put("granted", granted);
        ret.put("activeByFocusOS", prefs.getBoolean(KEY_DND_OWNED, false));
        ret.put("currentFilter", filter);
        call.resolve(ret);
    }

    @PluginMethod
    public void setDndEnabled(PluginCall call) {
        boolean enable = Boolean.TRUE.equals(call.getBoolean("enabled", false));
        Context ctx = getContext().getApplicationContext();
        boolean ok = true;
        if (enable) {
            ok = enableDndAndSavePrev(ctx);
        } else {
            restoreDndIfOwned(ctx);
        }
        JSObject ret = new JSObject();
        ret.put("ok", ok);
        call.resolve(ret);
    }

    @PluginMethod
    public void openDndSettings(PluginCall call) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            try {
                Intent intent = new Intent(Settings.ACTION_NOTIFICATION_POLICY_ACCESS_SETTINGS);
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                getContext().startActivity(intent);
                call.resolve(new JSObject().put("opened", true));
                return;
            } catch (Exception e) {
                call.reject("Could not open DND settings");
                return;
            }
        }
        call.resolve(new JSObject().put("opened", false));
    }

    @PluginMethod
    public void consumePendingTimerAction(PluginCall call) {
        SharedPreferences prefs = getContext().getSharedPreferences(FocusTimerService.PREFS_NAME, Context.MODE_PRIVATE);
        String action = prefs.getString(FocusTimerService.KEY_PENDING_TIMER_ACTION, null);
        long atMs = prefs.getLong(FocusTimerService.KEY_PENDING_TIMER_ACTION_AT, 0L);
        if (action != null) {
            prefs.edit()
                    .remove(FocusTimerService.KEY_PENDING_TIMER_ACTION)
                    .remove(FocusTimerService.KEY_PENDING_TIMER_ACTION_AT)
                    .apply();
        }
        JSObject ret = new JSObject();
        ret.put("action", action != null ? action : "");
        ret.put("atMs", atMs);
        call.resolve(ret);
    }

    @PluginMethod
    public void saveOrShareFile(PluginCall call) {
        String filename = call.getString("filename", "focus-os-export.bin");
        String mimeType = call.getString("mimeType", "application/octet-stream");
        String base64Data = call.getString("base64Data", "");
        String mode = call.getString("mode", "share");

        if (filename == null || filename.trim().isEmpty()) filename = "focus-os-export.bin";
        filename = filename.replaceAll("[^a-zA-Z0-9._-]", "_");
        if (base64Data == null || base64Data.isEmpty()) {
            call.reject("Missing export data");
            return;
        }

        byte[] bytes;
        try {
            bytes = Base64.decode(base64Data, Base64.DEFAULT);
        } catch (Exception e) {
            call.reject("Invalid base64 data");
            return;
        }

        Context ctx = getContext().getApplicationContext();
        if ("save".equalsIgnoreCase(mode)) {
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    ContentResolver resolver = ctx.getContentResolver();
                    ContentValues values = new ContentValues();
                    values.put(MediaStore.Downloads.DISPLAY_NAME, filename);
                    values.put(MediaStore.Downloads.MIME_TYPE, mimeType);
                    values.put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/FocusOS");
                    Uri uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
                    if (uri == null) {
                        call.reject("Could not create download file");
                        return;
                    }
                    try (OutputStream out = resolver.openOutputStream(uri)) {
                        if (out == null) {
                            call.reject("Could not open output stream");
                            return;
                        }
                        out.write(bytes);
                    }
                    JSObject ret = new JSObject();
                    ret.put("mode", "save");
                    ret.put("path", "Downloads/FocusOS/" + filename);
                    ret.put("uri", uri.toString());
                    call.resolve(ret);
                } else {
                    File dir = new File(ctx.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS), "FocusOS");
                    if (!dir.exists() && !dir.mkdirs()) {
                        call.reject("Could not create FocusOS export folder");
                        return;
                    }
                    File outFile = new File(dir, filename);
                    try (FileOutputStream fos = new FileOutputStream(outFile)) {
                        fos.write(bytes);
                    }
                    JSObject ret = new JSObject();
                    ret.put("mode", "save");
                    ret.put("path", outFile.getAbsolutePath());
                    ret.put("uri", Uri.fromFile(outFile).toString());
                    call.resolve(ret);
                }
            } catch (Exception e) {
                call.reject("Save failed: " + (e.getMessage() != null ? e.getMessage() : "IO error"));
            }
            return;
        }

        // Default: 'share' via cacheDir/exports + FileProvider chooser
        try {
            File exportDir = new File(ctx.getCacheDir(), "exports");
            if (!exportDir.exists() && !exportDir.mkdirs()) {
                call.reject("Could not create cache export directory");
                return;
            }
            File outFile = new File(exportDir, filename);
            try (FileOutputStream fos = new FileOutputStream(outFile)) {
                fos.write(bytes);
            }
            Uri contentUri = FileProvider.getUriForFile(
                    ctx,
                    ctx.getPackageName() + ".fileprovider",
                    outFile
            );
            Intent sendIntent = new Intent(Intent.ACTION_SEND);
            sendIntent.setType(mimeType);
            sendIntent.putExtra(Intent.EXTRA_STREAM, contentUri);
            sendIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            Intent chooser = Intent.createChooser(sendIntent, "Export from Focus OS");
            Activity activity = getActivity();
            if (activity != null) {
                activity.runOnUiThread(() -> activity.startActivity(chooser));
            } else {
                chooser.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                ctx.startActivity(chooser);
            }
            JSObject ret = new JSObject();
            ret.put("mode", "share");
            ret.put("uri", contentUri.toString());
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("Share failed: " + (e.getMessage() != null ? e.getMessage() : "IO error"));
        }
    }
}
