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
import android.text.Html;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;
import androidx.annotation.OptIn;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import androidx.media3.common.MediaItem;
import androidx.media3.common.MediaMetadata;
import androidx.media3.common.MimeTypes;
import androidx.media3.common.PlaybackException;
import androidx.media3.common.Player;
import androidx.media3.common.util.UnstableApi;
import androidx.media3.datasource.HttpDataSource;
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
import org.schabi.newpipe.extractor.stream.DeliveryMethod;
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

@OptIn(markerClass = UnstableApi.class)
@CapacitorPlugin(name = "NativeStream")
public class NativeStreamPlugin extends Plugin {
    private static final int REQ_POST_NOTIFICATIONS = 1042;
    private static final long POLL_INTERVAL_MS = 500L;

    // Strictly match 3-part H:MM:SS BEFORE 2-part MM:SS so "0:05:48 Debussy" never splits into "0:05" + "48"
    private static final Pattern TS_HMS_PATTERN = Pattern.compile("(?<![:\\d])(\\d{1,2}):(\\d{2}):(\\d{2})(?![:\\d])");
    private static final Pattern TS_MS_PATTERN = Pattern.compile("(?<![:\\d])(\\d{1,2}):(\\d{2})(?![:\\d])");
    private static final Pattern URL_SCRUB_PATTERN = Pattern.compile("https?://\\S+", Pattern.CASE_INSENSITIVE);
    private static final Pattern BARE_DIGITS_PATTERN = Pattern.compile("^\\d+$");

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

    // At most 1 secondary URL from the SAME already-fetched StreamInfo (strictly ZERO extra extractions)
    private volatile ResolvedMedia fallbackCandidate = null;
    private volatile boolean fallbackAttempted = false;
    private volatile MediaMetadata currentMediaMetadata = null;
    private volatile String currentMediaId = "";
    private volatile long pendingStartAtMs = 0L;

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

    private static boolean isHttpBlockedError(@NonNull Throwable error) {
        Throwable cur = error;
        int depth = 0;
        while (cur != null && depth++ < 8) {
            if (cur instanceof HttpDataSource.InvalidResponseCodeException) {
                int code = ((HttpDataSource.InvalidResponseCodeException) cur).responseCode;
                if (code == 403 || code == 410) return true;
            }
            String m = cur.getMessage();
            if (m != null && (m.contains("403") || m.contains("410"))) return true;
            cur = cur.getCause();
        }
        return false;
    }

    private static int findHttpStatusCode(@NonNull Throwable error) {
        Throwable cur = error;
        int depth = 0;
        while (cur != null && depth++ < 8) {
            if (cur instanceof HttpDataSource.InvalidResponseCodeException) {
                return ((HttpDataSource.InvalidResponseCodeException) cur).responseCode;
            }
            cur = cur.getCause();
        }
        return -1;
    }

    private static String toUserFriendlyError(@Nullable Throwable error, @Nullable String fallback) {
        String raw = "";
        if (error != null) {
            StringBuilder sb = new StringBuilder();
            Throwable cur = error;
            int depth = 0;
            while (cur != null && depth++ < 6) {
                if (cur.getMessage() != null && !cur.getMessage().isEmpty()) {
                    if (sb.length() > 0) sb.append(" | ");
                    sb.append(cur.getMessage());
                }
                cur = cur.getCause();
            }
            raw = sb.toString();
        } else if (fallback != null) {
            raw = fallback;
        }

        String lower = raw.toLowerCase(Locale.US);
        int code = error != null ? findHttpStatusCode(error) : -1;
        if (code == 403 || code == 410 || lower.contains("response code: 403") || lower.contains("response code: 410")
                || lower.contains("http 403") || lower.contains("http 410")) {
            return "Playback blocked (HTTP " + (code == 410 ? "410" : "403") + ") — turn off VPN/WARP and tap Retry";
        }
        if (lower.contains("got html document") || lower.contains("expected json")
                || lower.contains("recaptcha") || lower.contains("sign in to confirm")) {
            return "YouTube blocked this IP (turn off VPN/1.1.1.1 WARP and tap Retry)";
        }
        if (lower.contains("unable to resolve host") || lower.contains("failed to connect") || lower.contains("timeout")) {
            return "Network error — check connection and tap Retry";
        }

        String cleaned = URL_SCRUB_PATTERN.matcher(raw).replaceAll("").replaceAll("\\s+", " ").trim();
        if (cleaned.isEmpty() || cleaned.equalsIgnoreCase("source error")) {
            return "Could not play audio stream — tap Retry";
        }
        if (cleaned.length() > 110) {
            cleaned = cleaned.substring(0, 107).trim() + "...";
        }
        return cleaned;
    }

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
            // Try at most 1 secondary URL from the SAME already-fetched StreamInfo on HTTP 403/410
            if (hasActiveTrack && !fallbackAttempted && fallbackCandidate != null && isHttpBlockedError(error) && attachedPlayer != null) {
                fallbackAttempted = true;
                ResolvedMedia secondary = fallbackCandidate;
                fallbackCandidate = null;
                mainHandler.post(() -> {
                    if (!hasActiveTrack || attachedPlayer == null) return;
                    isBuffering = true;
                    MediaItem.Builder itemBuilder = new MediaItem.Builder()
                            .setMediaId(currentMediaId)
                            .setUri(secondary.url);
                    if (currentMediaMetadata != null) itemBuilder.setMediaMetadata(currentMediaMetadata);
                    if (secondary.mimeType != null && !secondary.mimeType.isEmpty()) {
                        itemBuilder.setMimeType(secondary.mimeType);
                    }
                    attachedPlayer.setMediaItem(itemBuilder.build());
                    applyVolumeLocked(attachedPlayer);
                    if (!currentIsLive && pendingStartAtMs > 0L) {
                        attachedPlayer.seekTo(pendingStartAtMs);
                    }
                    attachedPlayer.prepare();
                    attachedPlayer.setPlayWhenReady(true);
                    startPolling();
                    emitStateChange(false);
                });
                return;
            }

            isBuffering = false;
            stopPolling();
            JSObject payload = new JSObject();
            payload.put("message", toUserFriendlyError(error, "Playback error"));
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
                            onError.accept("Audio service disconnected");
                        }
                    } catch (Exception e) {
                        onError.accept(toUserFriendlyError(e, "Could not connect to audio service"));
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
                    onError.accept(toUserFriendlyError(e, "Could not start audio service"));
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
            if (w >= 320 && w <= 720 && (bw < 320 || bw > 720 || w > bw)) {
                best = img;
            } else if ((bw < 320 || bw <= 0) && w > bw) {
                best = img;
            }
        }
        return best != null ? best.getUrl() : "";
    }

    private static final class ResolvedMedia {
        final String url;
        final String mimeType;

        ResolvedMedia(String url, String mimeType) {
            this.url = url;
            this.mimeType = mimeType;
        }
    }

    private static void addUniqueCandidate(List<ResolvedMedia> out, @Nullable String url, @Nullable String mime) {
        if (url == null || url.isEmpty()) return;
        for (ResolvedMedia existing : out) {
            if (existing.url.equals(url)) return;
        }
        out.add(new ResolvedMedia(url, mime));
    }

    /**
     * Ordered candidate URLs from a single already-fetched StreamInfo:
     *  - Live: HLS first, then DASH.
     *  - VOD: progressive audio-only (M4A/AAC ~128–160 kbps first, then Opus/WebM), then HLS, then DASH, then muxed video.
     */
    private static List<ResolvedMedia> selectPlayableCandidates(StreamInfo info, boolean isLive) {
        List<ResolvedMedia> out = new ArrayList<>();
        if (isLive) {
            addUniqueCandidate(out, info.getHlsUrl(), MimeTypes.APPLICATION_M3U8);
            addUniqueCandidate(out, info.getDashMpdUrl(), MimeTypes.APPLICATION_MPD);
            return out;
        }

        List<AudioStream> audioStreams = info.getAudioStreams();
        if (audioStreams != null && !audioStreams.isEmpty()) {
            List<AudioStream> usable = new ArrayList<>();
            for (AudioStream s : audioStreams) {
                if (s != null && s.getContent() != null && !s.getContent().isEmpty()) {
                    usable.add(s);
                }
            }
            usable.sort(Comparator.comparingInt((AudioStream s) -> {
                int score = 0;
                if (s.getAudioTrackType() == AudioTrackType.ORIGINAL) score += 2000;
                if (s.getDeliveryMethod() == DeliveryMethod.PROGRESSIVE_HTTP) score += 800;
                String mime = s.getFormat() != null && s.getFormat().getMimeType() != null
                        ? s.getFormat().getMimeType().toLowerCase(Locale.US)
                        : "";
                int kbps = s.getAverageBitrate();
                if (mime.contains("mp4") || mime.contains("m4a") || mime.contains("aac")) {
                    score += 400;
                    if (kbps >= 112 && kbps <= 176) score += 120;
                } else if (mime.contains("webm") || mime.contains("opus")) {
                    score += 320;
                }
                if (kbps > 0) score += Math.min(200, kbps);
                return score;
            }).reversed());
            for (AudioStream s : usable) {
                String mime = s.getFormat() != null ? s.getFormat().getMimeType() : null;
                addUniqueCandidate(out, s.getContent(), mime);
            }
        }

        addUniqueCandidate(out, info.getHlsUrl(), MimeTypes.APPLICATION_M3U8);
        addUniqueCandidate(out, info.getDashMpdUrl(), MimeTypes.APPLICATION_MPD);

        List<VideoStream> videoStreams = info.getVideoStreams();
        if (videoStreams != null) {
            for (VideoStream v : videoStreams) {
                if (v != null && v.getContent() != null && !v.getContent().isEmpty()) {
                    String mime = v.getFormat() != null ? v.getFormat().getMimeType() : null;
                    addUniqueCandidate(out, v.getContent(), mime);
                }
            }
        }
        return out;
    }

    private static String decodeDescriptionHtml(@NonNull String raw) {
        String pre = raw.replaceAll("(?i)<br\\s*/?>", "\n")
                .replaceAll("(?i)</(p|div|li|tr)>", "\n");
        String decoded;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
            decoded = Html.fromHtml(pre, Html.FROM_HTML_MODE_LEGACY).toString();
        } else {
            //noinspection deprecation
            decoded = Html.fromHtml(pre).toString();
        }
        return decoded
                .replace('\u00A0', ' ')
                .replaceAll("(?i)<[^>]+>", "");
    }

    private static String cleanChapterTitle(@Nullable String raw) {
        if (raw == null) return "";
        String t = raw.trim();
        t = t.replaceAll("^\\d{1,3}\\s*[.):\\-]\\s+", "");
        t = t.replaceAll("^[\\[\\(\\{\\s\\-–—|:•·.)\\]]+", "")
                .replaceAll("[\\]\\)\\}\\s\\-–—|:•·.(]+$", "")
                .replaceAll("\\s+", " ")
                .trim();
        if (t.isEmpty() || BARE_DIGITS_PATTERN.matcher(t).matches()) return "";
        return t.length() > 100 ? t.substring(0, 100).trim() : t;
    }

    private static JSArray extractChapters(StreamInfo info) {
        List<StreamSegment> segments = info.getStreamSegments();
        JSArray arr = new JSArray();
        Map<Long, String> byTime = new LinkedHashMap<>();

        // 1. Always check official StreamSegments first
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

        // 2. Fallback: parse description timestamps (H:MM:SS strictly BEFORE MM:SS)
        if (byTime.isEmpty() && info.getDescription() != null && info.getDescription().content() != null) {
            String desc = decodeDescriptionHtml(info.getDescription().content());
            String[] lines = desc.split("\\r?\\n");
            for (String line : lines) {
                String trimmed = line.trim();
                if (trimmed.isEmpty() || trimmed.length() > 180) continue;

                long sec = -1L;
                int mStart = -1;
                int mEnd = -1;

                Matcher hms = TS_HMS_PATTERN.matcher(trimmed);
                if (hms.find()) {
                    sec = Long.parseLong(hms.group(1)) * 3600L
                            + Long.parseLong(hms.group(2)) * 60L
                            + Long.parseLong(hms.group(3));
                    mStart = hms.start();
                    mEnd = hms.end();
                } else {
                    Matcher ms = TS_MS_PATTERN.matcher(trimmed);
                    if (ms.find()) {
                        sec = Long.parseLong(ms.group(1)) * 60L
                                + Long.parseLong(ms.group(2));
                        mStart = ms.start();
                        mEnd = ms.end();
                    }
                }
                if (sec < 0) continue;

                String before = trimmed.substring(0, mStart);
                String after = trimmed.substring(mEnd);
                // Strip wrapping brackets right around the matched timestamp
                if (before.endsWith("[") || before.endsWith("(")) before = before.substring(0, before.length() - 1);
                if (after.startsWith("]") || after.startsWith(")")) after = after.substring(1);

                String title = mStart <= 8
                        ? cleanChapterTitle(!after.trim().isEmpty() ? after : before)
                        : cleanChapterTitle((before + " " + after).trim());

                if (!title.isEmpty() && !byTime.containsKey(sec)) {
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

        // STRICT SINGLE-SHOT EXTRACTION: never auto-retry StreamInfo.getInfo(...)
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
                List<ResolvedMedia> candidates = selectPlayableCandidates(info, isLive);
                if (candidates.isEmpty()) {
                    isBuffering = false;
                    call.reject("No playable audio stream found — tap Retry");
                    return;
                }

                final ResolvedMedia primary = candidates.get(0);
                final ResolvedMedia secondary = candidates.size() > 1 ? candidates.get(1) : null;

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

                        fallbackCandidate = secondary;
                        fallbackAttempted = false;
                        pendingStartAtMs = (!isLive && startAtSec > 0.0) ? (long) (startAtSec * 1000.0) : 0L;
                        currentMediaId = videoId.isEmpty() ? url : videoId;

                        MediaMetadata.Builder metaBuilder = new MediaMetadata.Builder()
                                .setTitle(title)
                                .setArtist(uploader)
                                .setAlbumTitle("Focus OS");
                        if (!thumbUrl.isEmpty()) {
                            metaBuilder.setArtworkUri(Uri.parse(thumbUrl));
                        }
                        currentMediaMetadata = metaBuilder.build();

                        MediaItem.Builder itemBuilder = new MediaItem.Builder()
                                .setMediaId(currentMediaId)
                                .setUri(primary.url)
                                .setMediaMetadata(currentMediaMetadata);
                        if (primary.mimeType != null && !primary.mimeType.isEmpty()) {
                            itemBuilder.setMimeType(primary.mimeType);
                        }

                        attachedPlayer.setMediaItem(itemBuilder.build());
                        applyVolumeLocked(attachedPlayer);
                        if (pendingStartAtMs > 0L) {
                            attachedPlayer.seekTo(pendingStartAtMs);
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
                String friendly = toUserFriendlyError(e, "Failed to extract YouTube stream — tap Retry");
                JSObject errPayload = new JSObject();
                errPayload.put("message", friendly);
                errPayload.put("videoId", currentVideoId != null ? currentVideoId : "");
                notifyListeners("error", errPayload);
                call.reject(friendly);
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
            fallbackCandidate = null;
            fallbackAttempted = false;
            pendingStartAtMs = 0L;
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
