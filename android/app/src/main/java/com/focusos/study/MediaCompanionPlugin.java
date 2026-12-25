package com.focusos.study;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ComponentName;
import android.content.ContentResolver;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.graphics.Bitmap;
import android.media.MediaMetadata;
import android.media.session.MediaController;
import android.media.session.MediaSessionManager;
import android.media.session.PlaybackState;
import android.os.SystemClock;
import android.provider.Settings;
import android.util.Base64;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.ByteArrayOutputStream;
import java.util.List;

@CapacitorPlugin(name = "MediaCompanion")
public class MediaCompanionPlugin extends Plugin {
    private static final String ENABLED_NOTIFICATION_LISTENERS = "enabled_notification_listeners";
    private static final int MAX_ARTWORK_PX = 160;
    private static final int ARTWORK_JPEG_QUALITY = 75;

    @PluginMethod
    public void isPermissionGranted(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("granted", hasListenerPermission(getContext()));
        call.resolve(ret);
    }

    @PluginMethod
    public void openPermissionSettings(PluginCall call) {
        Context ctx = getContext();
        if (ctx == null) {
            call.reject("Context unavailable");
            return;
        }
        try {
            Intent intent = new Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS);
            Activity activity = getActivity();
            if (activity != null) {
                activity.startActivity(intent);
            } else {
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                ctx.startActivity(intent);
            }
            JSObject ret = new JSObject();
            ret.put("opened", true);
            call.resolve(ret);
        } catch (SecurityException | ActivityNotFoundException e) {
            call.reject("Unable to open notification listener settings", e);
        }
    }

    @PluginMethod
    public void getState(PluginCall call) {
        Context ctx = getContext();
        if (ctx == null || !hasListenerPermission(ctx)) {
            call.resolve(emptyState(false));
            return;
        }

        try {
            MediaController controller = findExternalController(ctx);
            if (controller == null) {
                call.resolve(emptyState(true));
                return;
            }

            String packageName = safeString(controller.getPackageName());
            String appName = resolveAppName(ctx, packageName);
            MediaMetadata metadata = controller.getMetadata();
            PlaybackState playbackState = controller.getPlaybackState();
            boolean isPlaying = isPlaybackPlaying(playbackState);

            String title = firstNonEmpty(
                    metadata,
                    MediaMetadata.METADATA_KEY_TITLE,
                    MediaMetadata.METADATA_KEY_DISPLAY_TITLE
            );
            String artist = firstNonEmpty(
                    metadata,
                    MediaMetadata.METADATA_KEY_ARTIST,
                    MediaMetadata.METADATA_KEY_ALBUM_ARTIST,
                    MediaMetadata.METADATA_KEY_DISPLAY_SUBTITLE
            );

            long durationMs = 0L;
            if (metadata != null) {
                long rawDuration = metadata.getLong(MediaMetadata.METADATA_KEY_DURATION);
                if (rawDuration > 0L) {
                    durationMs = rawDuration;
                }
            }

            long positionMs = 0L;
            if (playbackState != null) {
                long rawPos = playbackState.getPosition();
                if (rawPos > 0L) {
                    positionMs = rawPos;
                    if (isPlaying && playbackState.getLastPositionUpdateTime() > 0L) {
                        long elapsed = SystemClock.elapsedRealtime() - playbackState.getLastPositionUpdateTime();
                        float speed = playbackState.getPlaybackSpeed();
                        if (elapsed > 0L && speed > 0f) {
                            positionMs += (long) (elapsed * speed);
                        }
                    }
                }
            }
            if (durationMs > 0L && positionMs > durationMs) {
                positionMs = durationMs;
            }

            JSObject ret = new JSObject();
            ret.put("granted", true);
            ret.put("active", true);
            ret.put("packageName", packageName);
            ret.put("appName", appName);
            ret.put("title", title);
            ret.put("artist", artist);
            ret.put("isPlaying", isPlaying);
            ret.put("positionSec", positionMs / 1000L);
            ret.put("durationSec", durationMs / 1000L);
            ret.put("artworkDataUrl", encodeArtwork(metadata));
            call.resolve(ret);
        } catch (SecurityException e) {
            call.resolve(emptyState(false));
        } catch (RuntimeException e) {
            call.resolve(emptyState(true));
        }
    }

    @PluginMethod
    public void control(PluginCall call) {
        JSObject ret = new JSObject();
        Context ctx = getContext();
        String action = call.getString("action", "");
        if (ctx == null || action == null || action.isEmpty() || !hasListenerPermission(ctx)) {
            ret.put("ok", false);
            call.resolve(ret);
            return;
        }

        try {
            MediaController controller = findExternalController(ctx);
            if (controller == null) {
                ret.put("ok", false);
                call.resolve(ret);
                return;
            }

            MediaController.TransportControls controls = controller.getTransportControls();
            if (controls == null) {
                ret.put("ok", false);
                call.resolve(ret);
                return;
            }

            boolean ok = true;
            switch (action) {
                case "playPause":
                    if (isPlaybackPlaying(controller.getPlaybackState())) {
                        controls.pause();
                    } else {
                        controls.play();
                    }
                    break;
                case "next":
                    controls.skipToNext();
                    break;
                case "prev":
                    controls.skipToPrevious();
                    break;
                default:
                    ok = false;
                    break;
            }

            ret.put("ok", ok);
            call.resolve(ret);
        } catch (SecurityException | RuntimeException e) {
            ret.put("ok", false);
            call.resolve(ret);
        }
    }

    private boolean hasListenerPermission(Context ctx) {
        if (ctx == null) {
            return false;
        }
        try {
            ContentResolver cr = ctx.getContentResolver();
            String packageName = ctx.getPackageName();
            if (cr == null || packageName == null || packageName.isEmpty()) {
                return false;
            }
            String enabled = Settings.Secure.getString(cr, ENABLED_NOTIFICATION_LISTENERS);
            if (enabled == null || enabled.isEmpty()) {
                return false;
            }
            for (String entry : enabled.split(":")) {
                ComponentName cn = ComponentName.unflattenFromString(entry.trim());
                if (cn != null && packageName.equals(cn.getPackageName())) {
                    return true;
                }
            }
            return false;
        } catch (SecurityException | RuntimeException e) {
            return false;
        }
    }

    private MediaController findExternalController(Context ctx) {
        MediaSessionManager msm = (MediaSessionManager) ctx.getSystemService(Context.MEDIA_SESSION_SERVICE);
        if (msm == null) {
            return null;
        }
        ComponentName component = new ComponentName(ctx, MediaCompanionService.class);
        List<MediaController> controllers = msm.getActiveSessions(component);
        if (controllers == null || controllers.isEmpty()) {
            return null;
        }

        String selfPackage = ctx.getPackageName();
        MediaController firstExternal = null;
        for (MediaController controller : controllers) {
            if (controller == null) {
                continue;
            }
            String ctrlPackage = controller.getPackageName();
            if (ctrlPackage == null || ctrlPackage.equals(selfPackage)) {
                continue;
            }
            if (isPlaybackPlaying(controller.getPlaybackState())) {
                return controller;
            }
            if (firstExternal == null) {
                firstExternal = controller;
            }
        }
        return firstExternal;
    }

    private boolean isPlaybackPlaying(PlaybackState state) {
        return state != null && state.getState() == PlaybackState.STATE_PLAYING;
    }

    private String resolveAppName(Context ctx, String packageName) {
        if (packageName == null || packageName.isEmpty()) {
            return "";
        }
        try {
            PackageManager pm = ctx.getPackageManager();
            if (pm == null) {
                return packageName;
            }
            ApplicationInfo info = pm.getApplicationInfo(packageName, 0);
            CharSequence label = pm.getApplicationLabel(info);
            if (label != null && label.length() > 0) {
                return label.toString();
            }
        } catch (PackageManager.NameNotFoundException | RuntimeException ignored) {
            // Fall back to package name if app label cannot be resolved.
        }
        return packageName;
    }

    private String firstNonEmpty(MediaMetadata metadata, String... keys) {
        if (metadata == null) {
            return "";
        }
        for (String key : keys) {
            CharSequence value = metadata.getText(key);
            if (value != null) {
                String str = value.toString().trim();
                if (!str.isEmpty()) {
                    return str;
                }
            }
        }
        return "";
    }

    private String encodeArtwork(MediaMetadata metadata) {
        if (metadata == null) {
            return "";
        }
        Bitmap source = metadata.getBitmap(MediaMetadata.METADATA_KEY_ALBUM_ART);
        if (source == null) {
            source = metadata.getBitmap(MediaMetadata.METADATA_KEY_ART);
        }
        if (source == null || source.isRecycled()) {
            return "";
        }
        int width = source.getWidth();
        int height = source.getHeight();
        if (width <= 0 || height <= 0) {
            return "";
        }

        Bitmap target = source;
        boolean createdScaled = false;
        try {
            int maxDim = Math.max(width, height);
            if (maxDim > MAX_ARTWORK_PX) {
                float scale = (float) MAX_ARTWORK_PX / (float) maxDim;
                int scaledW = Math.max(1, Math.round(width * scale));
                int scaledH = Math.max(1, Math.round(height * scale));
                target = Bitmap.createScaledBitmap(source, scaledW, scaledH, true);
                createdScaled = (target != source);
            }
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            if (!target.compress(Bitmap.CompressFormat.JPEG, ARTWORK_JPEG_QUALITY, out)) {
                return "";
            }
            return "data:image/jpeg;base64," + Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP);
        } catch (RuntimeException | OutOfMemoryError e) {
            return "";
        } finally {
            if (createdScaled && target != null && !target.isRecycled()) {
                target.recycle();
            }
        }
    }

    private String safeString(String value) {
        return value != null ? value : "";
    }

    private JSObject emptyState(boolean granted) {
        JSObject ret = new JSObject();
        ret.put("granted", granted);
        ret.put("active", false);
        ret.put("packageName", "");
        ret.put("appName", "");
        ret.put("title", "");
        ret.put("artist", "");
        ret.put("isPlaying", false);
        ret.put("positionSec", 0);
        ret.put("durationSec", 0);
        ret.put("artworkDataUrl", "");
        return ret;
    }
}
