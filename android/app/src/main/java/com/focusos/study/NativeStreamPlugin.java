package com.focusos.study;

import android.Manifest;
import android.app.Activity;
import android.content.ComponentName;
import android.content.Context;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import androidx.media3.common.MediaItem;
import androidx.media3.common.MediaMetadata;
import androidx.media3.common.MimeTypes;
import androidx.media3.common.PlaybackException;
import androidx.media3.common.Player;
import androidx.media3.session.MediaController;
import androidx.media3.session.SessionToken;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.common.util.concurrent.ListenableFuture;
import com.google.common.util.concurrent.MoreExecutors;

import org.schabi.newpipe.extractor.Image;
import org.schabi.newpipe.extractor.ServiceList;
import org.schabi.newpipe.extractor.stream.AudioStream;
import org.schabi.newpipe.extractor.stream.AudioTrackType;
import org.schabi.newpipe.extractor.stream.StreamInfo;
import org.schabi.newpipe.extractor.stream.StreamSegment;
import org.schabi.newpipe.extractor.stream.StreamType;
import org.schabi.newpipe.extractor.stream.VideoStream;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

@CapacitorPlugin(name = "NativeStream")
public class NativeStreamPlugin extends Plugin {
    private static final int REQ_POST_NOTIFICATIONS = 1042;
    private static final long POLL_INTERVAL_MS = 500L;

    private static final Pattern TS_START_PATTERN = Pattern.compile(
            "^\\s*(?:\\d{1,3}[.)]\\s*)?[\\[\\(]?((?:\\d{1,2}:)?\\d{1,2}:\\d{2})[\\]\\)]?\\s*[-–—|:.]*\\s*(.+?)\\s*$"
    );
    private static final Pattern TS_END_PATTERN = Pattern.compile(
            "^\\s*(?:\\d{1,3}[.)]\\s*)?(.+?)\\s*[-–—|]*\\s*[\\[\\(]?((?:\\d{1,2}:)?\\d{1,2}:\\d{2})[\\]\\)]?\\s*$"
    );

    private final ExecutorService executor = Executors.newSingleThreadExecutor();
    private final Handler mainHandler = new Handler(Looper.getMainLooper());

    private MediaController mediaController;
    private ListenableFuture<MediaController> controllerFuture;
    private Player attachedPlayer;

    private volatile int requestSeq = 0;

    private volatile float targetVolume = 0.75f;
    private volatile boolean isMuted = false;
    private volatile String currentVideoId = null;
    private volatile String currentTitle = "";
    private volatile String currentUploader = "";
    private volatile String currentThumbnailUrl = "";
    private volatile long currentDurationSec = 0L;
    private volatile boolean currentIsLive = false;
    private volatile boolean isBuffering = false;
    private volatile boolean hasActiveTrack = false;

    private final Runnable pollRunnable = new Runnable() {
        @Override
        public void run() {
            if (!hasActiveTrack || attachedPlayer == null) return;
            emitStateChange(false);
            if (attachedPlayer.isPlaying() || isBuffering) {
                mainHandler.postDelayed(this, POLL_INTERVAL_MS);
            }
        }
    };

    private final Player.Listener playerListener = new Player.Listener() {
        @Override
        public void onIsPlayingChanged(boolean isPlaying) {
            if (!hasActiveTrack) return;
            if (isPlaying) {
                isBuffering = false;
                startPolling();
            } else {
                stopPolling();
            }
            emitStateChange(false);
        }

        @Override
        public void onPlaybackStateChanged(int playbackState) {
            if (!hasActiveTrack) return;
            if (playbackState == Player.STATE_BUFFERING) {
                isBuffering = true;
                startPolling();
                emitStateChange(false);
            } else if (playbackState == Player.STATE_READY) {
                isBuffering = false;
                if (attachedPlayer != null && !currentIsLive) {
                    long durMs = attachedPlayer.getDuration();
                    if (durMs > 0) currentDurationSec = durMs / 1000L;
                }
                emitStateChange(false);
            } else if (playbackState == Player.STATE_ENDED) {
                isBuffering = false;
                stopPolling();
                emitStateChange(true);
                JSObject endedPayload = new JSObject();
                endedPayload.put("videoId", currentVideoId != null ? currentVideoId : "");
                notifyListeners("ended", endedPayload);
            } else if (playbackState == Player.STATE_IDLE) {
                isBuffering = false;
                stopPolling();
            }
        }

        @Override
        public void onPlayerError(@NonNull PlaybackException error) {
            isBuffering = false;
            stopPolling();
            JSObject payload = new JSObject();
            payload.put("message", error.getMessage() != null ? error.getMessage() : "Playback error");
            payload.put("videoId", currentVideoId != null ? currentVideoId : "");
            notifyListeners("error", payload);
            emitStateChange(false);
        }
    };

    @Override
    public void load() {
        super.load();
        FocusAudioService.setMediaActionListener(action -> mainHandler.post(() -> {
            JSObject payload = new JSObject();
            payload.put("action", action);
            notifyListeners("mediaAction", payload);
        }));
    }

    @Override
    protected void handleOnDestroy() {
        stopPolling();
        FocusAudioService.setMediaActionListener(null);
        detachPlayerListener();
        if (controllerFuture != null) {
            MediaController.releaseFuture(controllerFuture);
            controllerFuture = null;
        }
        mediaController = null;
        executor.shutdownNow();
        super.handleOnDestroy();
    }

    private void detachPlayerListener() {
        if (attachedPlayer != null) {
            try {
                attachedPlayer.removeListener(playerListener);
            } catch (Exception ignored) {
            }
            attachedPlayer = null;
        }
    }

    private void attachPlayerListener(@NonNull Player player) {
        if (attachedPlayer == player) return;
        detachPlayerListener();
        attachedPlayer = player;
        attachedPlayer.addListener(playerListener);
    }

    private void ensureMediaController(@NonNull Runnable onReady, @NonNull java.util.function.Consumer<String> onError) {
        mainHandler.post(() -> {
            if (mediaController != null && mediaController.isConnected()) {
                attachPlayerListener(mediaController);
                onReady.run();
                return;
            }
            if (controllerFuture != null && !controllerFuture.isDone()) {
                controllerFuture.addListener(() -> {
                    try {
                        MediaController mc = controllerFuture.get();
                        if (mc != null && mc.isConnected()) {
                            mediaController = mc;
                            attachPlayerListener(mc);
                            onReady.run();
                        } else {
                            onError.accept("MediaController disconnected");
                        }
                    } catch (Exception e) {
                        onError.accept(e.getMessage() != null ? e.getMessage() : "Could not connect to audio service");
                    }
                }, ContextCompat.getMainExecutor(getContext()));
                return;
            }

            Context ctx = getContext().getApplicationContext();
            SessionToken token = new SessionToken(ctx, new ComponentName(ctx, FocusAudioService.class));
            controllerFuture = new MediaController.Builder(ctx, token).buildAsync();
            controllerFuture.addListener(() -> {
                try {
                    MediaController mc = controllerFuture.get();
                    mediaController = mc;
                    attachPlayerListener(mc);
                    onReady.run();
                } catch (Exception e) {
                    controllerFuture = null;
                    onError.accept(e.getMessage() != null ? e.getMessage() : "Could not start audio service");
                }
            }, MoreExecutors.directExecutor());
        });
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

    private void startPolling() {
        mainHandler.removeCallbacks(pollRunnable);
        if (hasActiveTrack) {
            mainHandler.postDelayed(pollRunnable, POLL_INTERVAL_MS);
        }
    }

    private void stopPolling() {
        mainHandler.removeCallbacks(pollRunnable);
    }

    private void applyVolumeLocked(@NonNull Player player) {
        float effective = isMuted ? 0f : Math.max(0f, Math.min(1f, targetVolume));
        player.setVolume(effective);
    }

    private JSObject buildStateObject(boolean ended) {
        JSObject obj = new JSObject();
        Player p = attachedPlayer;
        boolean playing = p != null && p.isPlaying();
        long curSec = 0L;
        long durSec = currentDurationSec;
        if (p != null) {
            long posMs = p.getCurrentPosition();
            if (posMs > 0) curSec = posMs / 1000L;
            if (!currentIsLive) {
                long dMs = p.getDuration();
                if (dMs > 0) durSec = dMs / 1000L;
            }
        }
        obj.put("isPlaying", playing);
        obj.put("isBuffering", isBuffering);
        obj.put("currentTimeSec", curSec);
        obj.put("durationSec", currentIsLive ? 0L : durSec);
        obj.put("isLive", currentIsLive);
        obj.put("volume", (double) targetVolume);
        obj.put("muted", isMuted);
        obj.put("videoId", currentVideoId != null ? currentVideoId : "");
        obj.put("title", currentTitle != null ? currentTitle : "");
        obj.put("uploader", currentUploader != null ? currentUploader : "");
        obj.put("thumbnailUrl", currentThumbnailUrl != null ? currentThumbnailUrl : "");
        obj.put("ended", ended);
        return obj;
    }

    private void emitStateChange(boolean ended) {
        if (Looper.myLooper() == Looper.getMainLooper()) {
            notifyListeners("stateChange", buildStateObject(ended));
        } else {
            mainHandler.post(() -> notifyListeners("stateChange", buildStateObject(ended)));
        }
    }

    private static String pickBestThumbnail(List<Image> thumbnails) {
        if (thumbnails == null || thumbnails.isEmpty()) return "";
        Image best = null;
        for (Image img : thumbnails) {
            if (img == null || img.getUrl() == null || img.getUrl().isEmpty()) continue;
            if (best == null) {
                best = img;
                continue;
            }
            int w = img.getWidth();
            int bw = best.getWidth();
            // Prefer a balanced thumbnail around 320-720px wide
            if (w >= 320 && w <= 720 && (bw < 320 || bw > 720 || w > bw)) {
                best = img;
            } else if ((bw < 320 || bw <= 0) && w > bw) {
                best = img;
            }
        }
        return best != null ? best.getUrl() : "";
    }

    private static class ResolvedMedia {
        String url;
        String mimeType;
    }

    @Nullable
    private static ResolvedMedia selectPlayableStream(StreamInfo info, boolean isLive) {
        ResolvedMedia out = new ResolvedMedia();
        if (isLive) {
            String hls = info.getHlsUrl();
            if (hls != null && !hls.isEmpty()) {
                out.url = hls;
                out.mimeType = MimeTypes.APPLICATION_M3U8;
                return out;
            }
            String dash = info.getDashMpdUrl();
            if (dash != null && !dash.isEmpty()) {
                out.url = dash;
                out.mimeType = MimeTypes.APPLICATION_MPD;
                return out;
            }
            return null;
        }

        List<AudioStream> audioStreams = info.getAudioStreams();
        if (audioStreams != null && !audioStreams.isEmpty()) {
            List<AudioStream> usable = new ArrayList<>();
            for (AudioStream s : audioStreams) {
                if (s != null && s.getContent() != null && !s.getContent().isEmpty()) {
                    usable.add(s);
                }
            }
            if (!usable.isEmpty()) {
                usable.sort(Comparator.comparingInt((AudioStream s) -> {
                    int score = 0;
                    // Prefer original audio track when multi-track dubbing exists
                    if (s.getAudioTrackType() == AudioTrackType.ORIGINAL) score += 2000;
                    String mime = s.getFormat() != null && s.getFormat().getMimeType() != null
                            ? s.getFormat().getMimeType().toLowerCase(Locale.US)
                            : "";
                    if (mime.contains("mp4") || mime.contains("m4a") || mime.contains("aac")) score += 400;
                    else if (mime.contains("webm") || mime.contains("opus")) score += 350;
                    int kbps = s.getAverageBitrate();
                    if (kbps > 0) score += Math.min(320, kbps);
                    return score;
                }).reversed());
                AudioStream best = usable.get(0);
                out.url = best.getContent();
                if (best.getFormat() != null && best.getFormat().getMimeType() != null) {
                    out.mimeType = best.getFormat().getMimeType();
                }
                return out;
            }
        }

        // Fallback to muxed video stream if audio-only list is empty
        List<VideoStream> videoStreams = info.getVideoStreams();
        if (videoStreams != null) {
            for (VideoStream v : videoStreams) {
                if (v != null && v.getContent() != null && !v.getContent().isEmpty()) {
                    out.url = v.getContent();
                    if (v.getFormat() != null && v.getFormat().getMimeType() != null) {
                        out.mimeType = v.getFormat().getMimeType();
                    }
                    return out;
                }
            }
        }
        return null;
    }

    private static long parseTimestampSec(String ts) {
        if (ts == null) return -1L;
        String[] parts = ts.trim().split(":");
        if (parts.length == 2) {
            return Long.parseLong(parts[0]) * 60L + Long.parseLong(parts[1]);
        }
        if (parts.length == 3) {
            return Long.parseLong(parts[0]) * 3600L + Long.parseLong(parts[1]) * 60L + Long.parseLong(parts[2]);
        }
        return -1L;
    }

    private static String cleanChapterTitle(String raw) {
        if (raw == null) return "";
        String t = raw.replaceAll("^[\\s\\-–—|:.)\\]]+", "")
                .replaceAll("[\\s\\-–—|:(]+$", "")
                .replaceAll("\\s+", " ")
                .trim();
        return t.length() > 100 ? t.substring(0, 100).trim() : t;
    }

    private static JSArray extractChapters(StreamInfo info) {
        List<StreamSegment> segments = info.getStreamSegments();
        JSArray arr = new JSArray();
        Map<Long, String> byTime = new LinkedHashMap<>();

        if (segments != null && !segments.isEmpty()) {
            for (StreamSegment seg : segments) {
                if (seg == null) continue;
                long sec = Math.max(0L, seg.getStartTimeSeconds());
                String title = cleanChapterTitle(seg.getTitle());
                if (!title.isEmpty() && !byTime.containsKey(sec)) {
                    byTime.put(sec, title);
                }
            }
        }

        if (byTime.isEmpty() && info.getDescription() != null && info.getDescription().content() != null) {
            String desc = info.getDescription().content().replaceAll("<[^>]+>", "\n");
            String[] lines = desc.split("\\r?\\n");
            for (String line : lines) {
                String trimmed = line.trim();
                if (trimmed.isEmpty() || trimmed.length() > 160) continue;
                Matcher mStart = TS_START_PATTERN.matcher(trimmed);
                long sec = -1L;
                String title = "";
                if (mStart.matches()) {
                    sec = parseTimestampSec(mStart.group(1));
                    title = cleanChapterTitle(mStart.group(2));
                } else {
                    Matcher mEnd = TS_END_PATTERN.matcher(trimmed);
                    if (mEnd.matches()) {
                        sec = parseTimestampSec(mEnd.group(2));
                        title = cleanChapterTitle(mEnd.group(1));
                    }
                }
                if (sec >= 0 && !title.isEmpty() && !byTime.containsKey(sec)) {
                    byTime.put(sec, title);
                }
            }
        }

        List<Long> sortedTimes = new ArrayList<>(byTime.keySet());
        sortedTimes.sort(Long::compareTo);
        for (Long sec : sortedTimes) {
            JSObject ch = new JSObject();
            ch.put("timeSec", sec);
            ch.put("title", byTime.get(sec));
            arr.put(ch);
        }
        return arr;
    }

    @PluginMethod
    public void loadAndPlay(PluginCall call) {
        String url = call.getString("url", "");
        if (url == null || url.trim().isEmpty()) {
            call.reject("Missing YouTube URL");
            return;
        }
        double startAtSec = call.getDouble("startAtSec", 0.0);
        String titleOverride = call.getString("titleOverride", "");
        final int seq = ++requestSeq;

        requestNotificationsIfNeeded();
        isBuffering = true;

        executor.execute(() -> {
            try {
                OkHttpDownloader.ensureInitialized();
                StreamInfo info = StreamInfo.getInfo(ServiceList.YouTube, url.trim());
                if (seq != requestSeq) {
                    call.resolve(new JSObject().put("cancelled", true));
                    return;
                }

                StreamType type = info.getStreamType();
                boolean isLive = type == StreamType.LIVE_STREAM || type == StreamType.AUDIO_LIVE_STREAM;
                ResolvedMedia media = selectPlayableStream(info, isLive);
                if (media == null || media.url == null || media.url.isEmpty()) {
                    isBuffering = false;
                    call.reject("No playable audio stream found");
                    return;
                }

                String videoId = info.getId() != null ? info.getId() : "";
                String title = (titleOverride != null && !titleOverride.trim().isEmpty())
                        ? titleOverride.trim()
                        : (info.getName() != null ? info.getName() : "YouTube Stream");
                String uploader = info.getUploaderName() != null ? info.getUploaderName() : "YouTube";
                long durationSec = isLive ? 0L : Math.max(0L, info.getDuration());
                String thumbUrl = pickBestThumbnail(info.getThumbnails());
                JSArray chapters = extractChapters(info);

                ensureMediaController(() -> {
                    if (seq != requestSeq) {
                        call.resolve(new JSObject().put("cancelled", true));
                        return;
                    }
                    mainHandler.post(() -> {
                        if (attachedPlayer == null) {
                            isBuffering = false;
                            call.reject("Player unavailable");
                            return;
                        }
                        currentVideoId = videoId;
                        currentTitle = title;
                        currentUploader = uploader;
                        currentThumbnailUrl = thumbUrl;
                        currentDurationSec = durationSec;
                        currentIsLive = isLive;
                        hasActiveTrack = true;
                        isBuffering = true;

                        MediaMetadata.Builder metaBuilder = new MediaMetadata.Builder()
                                .setTitle(title)
                                .setArtist(uploader)
                                .setAlbumTitle("Focus OS");
                        if (!thumbUrl.isEmpty()) {
                            metaBuilder.setArtworkUri(Uri.parse(thumbUrl));
                        }

                        MediaItem.Builder itemBuilder = new MediaItem.Builder()
                                .setMediaId(videoId.isEmpty() ? url : videoId)
                                .setUri(media.url)
                                .setMediaMetadata(metaBuilder.build());
                        if (media.mimeType != null && !media.mimeType.isEmpty()) {
                            itemBuilder.setMimeType(media.mimeType);
                        }

                        attachedPlayer.setMediaItem(itemBuilder.build());
                        applyVolumeLocked(attachedPlayer);
                        if (!isLive && startAtSec > 0.0) {
                            attachedPlayer.seekTo((long) (startAtSec * 1000.0));
                        }
                        attachedPlayer.prepare();
                        attachedPlayer.setPlayWhenReady(true);
                        startPolling();
                        emitStateChange(false);

                        JSObject result = new JSObject();
                        result.put("videoId", videoId);
                        result.put("title", title);
                        result.put("uploader", uploader);
                        result.put("durationSec", durationSec);
                        result.put("isLive", isLive);
                        result.put("thumbnailUrl", thumbUrl);
                        result.put("chapters", chapters);
                        call.resolve(result);
                    });
                }, errMsg -> {
                    isBuffering = false;
                    call.reject(errMsg);
                });
            } catch (Exception e) {
                if (seq == requestSeq) isBuffering = false;
                String msg = e.getMessage() != null ? e.getMessage() : "Failed to extract YouTube stream";
                JSObject errPayload = new JSObject();
                errPayload.put("message", msg);
                errPayload.put("videoId", currentVideoId != null ? currentVideoId : "");
                notifyListeners("error", errPayload);
                call.reject(msg);
            }
        });
    }

    @PluginMethod
    public void pause(PluginCall call) {
        mainHandler.post(() -> {
            if (attachedPlayer != null) {
                attachedPlayer.pause();
            }
            stopPolling();
            emitStateChange(false);
            call.resolve();
        });
    }

    @PluginMethod
    public void resume(PluginCall call) {
        mainHandler.post(() -> {
            if (attachedPlayer != null && hasActiveTrack) {
                applyVolumeLocked(attachedPlayer);
                attachedPlayer.play();
                startPolling();
            }
            emitStateChange(false);
            call.resolve();
        });
    }

    @PluginMethod
    public void stop(PluginCall call) {
        requestSeq++;
        mainHandler.post(() -> {
            hasActiveTrack = false;
            isBuffering = false;
            stopPolling();
            currentVideoId = null;
            currentTitle = "";
            currentUploader = "";
            currentThumbnailUrl = "";
            currentDurationSec = 0L;
            currentIsLive = false;
            if (attachedPlayer != null) {
                attachedPlayer.stop();
                attachedPlayer.clearMediaItems();
            }
            emitStateChange(false);
            call.resolve();
        });
    }

    @PluginMethod
    public void seekTo(PluginCall call) {
        double seconds = call.getDouble("seconds", 0.0);
        mainHandler.post(() -> {
            if (attachedPlayer != null && hasActiveTrack && !currentIsLive) {
                attachedPlayer.seekTo(Math.max(0L, (long) (seconds * 1000.0)));
                emitStateChange(false);
            }
            call.resolve();
        });
    }

    @PluginMethod
    public void setVolume(PluginCall call) {
        double vol = call.getDouble("volume", (double) targetVolume);
        targetVolume = (float) Math.max(0.0, Math.min(1.0, vol));
        if (targetVolume > 0f && isMuted) {
            isMuted = false;
        }
        mainHandler.post(() -> {
            if (attachedPlayer != null) {
                applyVolumeLocked(attachedPlayer);
            }
            emitStateChange(false);
            call.resolve();
        });
    }

    @PluginMethod
    public void setMuted(PluginCall call) {
        isMuted = Boolean.TRUE.equals(call.getBoolean("muted", false));
        mainHandler.post(() -> {
            if (attachedPlayer != null) {
                applyVolumeLocked(attachedPlayer);
            }
            emitStateChange(false);
            call.resolve();
        });
    }

    @PluginMethod
    public void getState(PluginCall call) {
        mainHandler.post(() -> call.resolve(buildStateObject(false)));
    }
}
