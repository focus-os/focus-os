package com.focusos.study;

import android.Manifest;
import android.app.Activity;
import android.content.ComponentName;
import android.content.ContentResolver;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.media.MediaMetadataRetriever;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.provider.OpenableColumns;
import android.text.Html;
import android.util.Base64;
import android.webkit.CookieManager;
import android.webkit.MimeTypeMap;

import androidx.activity.result.ActivityResult;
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
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.common.util.concurrent.ListenableFuture;
import com.google.common.util.concurrent.MoreExecutors;

import org.schabi.newpipe.extractor.Image;
import org.schabi.newpipe.extractor.InfoItem;
import org.schabi.newpipe.extractor.ServiceList;
import org.schabi.newpipe.extractor.exceptions.ReCaptchaException;
import org.schabi.newpipe.extractor.exceptions.SignInConfirmNotBotException;
import org.schabi.newpipe.extractor.search.SearchExtractor;
import org.schabi.newpipe.extractor.stream.AudioStream;
import org.schabi.newpipe.extractor.stream.AudioTrackType;
import org.schabi.newpipe.extractor.stream.DeliveryMethod;
import org.schabi.newpipe.extractor.stream.StreamInfo;
import org.schabi.newpipe.extractor.stream.StreamInfoItem;
import org.schabi.newpipe.extractor.stream.StreamSegment;
import org.schabi.newpipe.extractor.stream.StreamType;
import org.schabi.newpipe.extractor.stream.VideoStream;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;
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

    private static final int MAX_ART_PX = 1024;
    private static final String DIR_LOCAL_AUDIO = "local_audio";
    private static final String DIR_LOCAL_ART = "local_art";

    private final ExecutorService executor = Executors.newSingleThreadExecutor();
    private final ExecutorService localIoExecutor = Executors.newSingleThreadExecutor();
    private final Handler mainHandler = new Handler(Looper.getMainLooper());

    private MediaController mediaController;
    private ListenableFuture<MediaController> controllerFuture;
    private Player attachedPlayer;

    private volatile int requestSeq = 0;

    private volatile float targetVolume = 0.75f;
    private volatile boolean isMuted = false;
    private volatile String currentSourceMode = ""; // "builtin" | "local" | "stream" | ""
    private volatile String currentTrackId = "";
    private volatile String currentArtworkPath = "";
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

    private static boolean isYouTubeUrl(@NonNull String rawUrl) {
        try {
            Uri uri = Uri.parse(rawUrl);
            String host = uri.getHost();
            if (host == null || host.isEmpty()) return false;
            String h = host.toLowerCase(Locale.US);
            return h.equals("youtube.com") || h.endsWith(".youtube.com")
                    || h.equals("youtu.be") || h.endsWith(".youtu.be")
                    || h.equals("youtube-nocookie.com") || h.endsWith(".youtube-nocookie.com")
                    || h.equals("googlevideo.com") || h.endsWith(".googlevideo.com")
                    || h.equals("yt.be") || h.endsWith(".yt.be");
        } catch (Exception ignored) {
            return false;
        }
    }

    private static boolean isSoundCloudUrl(@Nullable String rawUrl) {
        if (rawUrl == null || rawUrl.isEmpty()) return false;
        try {
            Uri uri = Uri.parse(rawUrl);
            String host = uri.getHost();
            if (host != null) {
                String h = host.toLowerCase(Locale.US);
                return h.equals("soundcloud.com") || h.endsWith(".soundcloud.com");
            }
        } catch (Exception ignored) {
        }
        return rawUrl.toLowerCase(Locale.US).contains("soundcloud.com");
    }

    private static boolean isDirectStreamUrl(@NonNull String rawUrl) {
        try {
            Uri uri = Uri.parse(rawUrl);
            String scheme = uri.getScheme();
            if (scheme == null) return false;
            String s = scheme.toLowerCase(Locale.US);
            if (!"http".equals(s) && !"https".equals(s)) return false;
            if (isYouTubeUrl(rawUrl) || isSoundCloudUrl(rawUrl)) return false;

            String path = uri.getPath();
            String lowerPath = path != null ? path.toLowerCase(Locale.US) : "";
            String lowerUrl = rawUrl.toLowerCase(Locale.US);
            if (lowerPath.endsWith(".mp3") || lowerPath.endsWith(".aac")
                    || lowerPath.endsWith(".m4a") || lowerPath.endsWith(".ogg")
                    || lowerPath.endsWith(".oga") || lowerPath.endsWith(".opus")
                    || lowerPath.endsWith(".m3u8")) {
                return true;
            }
            // Icecast / Shoutcast HTTP(S) radio streams
            if (uri.getPort() > 0 && uri.getPort() != 80 && uri.getPort() != 443) {
                return true;
            }
            String host = uri.getHost() != null ? uri.getHost().toLowerCase(Locale.US) : "";
            return host.startsWith("ice") || host.contains("stream") || host.contains("radio")
                    || host.contains("shoutcast") || host.contains("icecast")
                    || lowerPath.contains("/stream") || lowerPath.contains("/live")
                    || lowerPath.contains("/radio") || lowerPath.contains("/listen")
                    || lowerPath.contains("/icecast") || lowerPath.contains("/shoutcast")
                    || lowerPath.contains("/mp3") || lowerPath.contains("/aac")
                    || lowerPath.contains("/ogg") || lowerUrl.contains(";stream");
        } catch (Exception ignored) {
            return false;
        }
    }

    private static boolean isStaticAudioFileExtension(@NonNull String rawUrl) {
        try {
            String path = Uri.parse(rawUrl).getPath();
            String lowerPath = path != null ? path.toLowerCase(Locale.US) : "";
            return lowerPath.endsWith(".mp3") || lowerPath.endsWith(".aac")
                    || lowerPath.endsWith(".m4a") || lowerPath.endsWith(".ogg")
                    || lowerPath.endsWith(".oga") || lowerPath.endsWith(".opus");
        } catch (Exception ignored) {
            return false;
        }
    }

    private static boolean isBotCheckOrSignInError(@Nullable Throwable error) {
        Throwable cur = error;
        int depth = 0;
        while (cur != null && depth++ < 8) {
            if (cur instanceof SignInConfirmNotBotException || cur instanceof ReCaptchaException) {
                return true;
            }
            String m = cur.getMessage();
            if (m != null) {
                String lower = m.toLowerCase(Locale.US);
                if (lower.contains("sign in to confirm")
                        || lower.contains("not a bot")
                        || lower.contains("recaptcha")) {
                    return true;
                }
            }
            cur = cur.getCause();
        }
        return false;
    }

    private static boolean isIpv4RetryableError(@Nullable Throwable error) {
        if (error == null) return false;
        if (isBotCheckOrSignInError(error)) return true;
        int code = findHttpStatusCode(error);
        if (code == 403 || code == 429) return true;
        Throwable cur = error;
        int depth = 0;
        while (cur != null && depth++ < 8) {
            String m = cur.getMessage();
            if (m != null) {
                String lower = m.toLowerCase(Locale.US);
                if (lower.contains("response code: 403") || lower.contains("response code: 429")
                        || lower.contains("http 403") || lower.contains("http 429")
                        || lower.contains("got 403") || lower.contains("got 429")) {
                    return true;
                }
            }
            cur = cur.getCause();
        }
        return false;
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
        public void onPlayWhenReadyChanged(boolean playWhenReady, int reason) {
            if (!hasActiveTrack) return;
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
                endedPayload.put("sourceMode", currentSourceMode != null ? currentSourceMode : "");
                endedPayload.put("trackId", currentTrackId != null ? currentTrackId : "");
                notifyListeners("ended", endedPayload);
            } else if (playbackState == Player.STATE_IDLE) {
                isBuffering = false;
                stopPolling();
            }
        }

        @Override
        public void onPlayerError(@NonNull PlaybackException error) {
            // Try at most 1 secondary URL from the SAME already-fetched StreamInfo on HTTP 403/410
            if (hasActiveTrack && "stream".equals(currentSourceMode) && !fallbackAttempted
                    && fallbackCandidate != null && isHttpBlockedError(error) && attachedPlayer != null) {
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
            payload.put("sourceMode", currentSourceMode != null ? currentSourceMode : "");
            payload.put("trackId", currentTrackId != null ? currentTrackId : "");
            notifyListeners("error", payload);
            emitStateChange(false);
        }

        @Override
        public void onMediaMetadataChanged(@NonNull MediaMetadata mediaMetadata) {
            if (!hasActiveTrack || !"stream".equals(currentSourceMode)) return;
            boolean changed = false;
            CharSequence rawTitle = mediaMetadata.title;
            if (rawTitle != null) {
                String nextTitle = rawTitle.toString().trim();
                if (!nextTitle.isEmpty() && !nextTitle.equals(currentTitle)) {
                    currentTitle = nextTitle;
                    changed = true;
                }
            }
            CharSequence rawArtist = mediaMetadata.artist;
            if (rawArtist != null) {
                String nextArtist = rawArtist.toString().trim();
                if (!nextArtist.isEmpty() && !nextArtist.equals(currentUploader)) {
                    currentUploader = nextArtist;
                    changed = true;
                }
            }
            if (changed) {
                emitStateChange(false);
            }
        }
    };

    @Override
    public void load() {
        super.load();
        OkHttpDownloader.initContext(getContext());
        FocusAudioService.setMediaActionListener(action -> mainHandler.post(() -> {
            if (!hasActiveTrack && ("play".equals(action) || "pause".equals(action))) return;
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
        localIoExecutor.shutdownNow();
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
        boolean playWhenReady = p != null && p.getPlayWhenReady();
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
        obj.put("sourceMode", currentSourceMode != null ? currentSourceMode : "");
        obj.put("trackId", currentTrackId != null ? currentTrackId : "");
        obj.put("isPlaying", playing);
        obj.put("playWhenReady", playWhenReady);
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
        obj.put("artworkPath", currentArtworkPath != null ? currentArtworkPath : "");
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

    /**
     * Ordered candidate URLs from a SoundCloud StreamInfo:
     * strongly prefers PROGRESSIVE_HTTP audio streams sorted by highest bitrate (MP3 / M4A first),
     * falling back to HLS audio/manifest only if no progressive stream is available.
     */
    private static List<ResolvedMedia> selectSoundCloudCandidates(StreamInfo info) {
        List<ResolvedMedia> out = new ArrayList<>();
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
                if (s.getDeliveryMethod() == DeliveryMethod.PROGRESSIVE_HTTP) {
                    score += 10000;
                }
                int kbps = s.getAverageBitrate();
                if (kbps > 0) {
                    score += Math.min(1000, kbps) * 4;
                }
                String mime = s.getFormat() != null && s.getFormat().getMimeType() != null
                        ? s.getFormat().getMimeType().toLowerCase(Locale.US)
                        : "";
                if (mime.contains("mpeg") || mime.contains("mp3")) {
                    score += 3;
                } else if (mime.contains("mp4") || mime.contains("m4a") || mime.contains("aac")) {
                    score += 2;
                } else if (mime.contains("opus") || mime.contains("ogg")) {
                    score += 1;
                }
                return score;
            }).reversed());
            for (AudioStream s : usable) {
                String mime = s.getFormat() != null ? s.getFormat().getMimeType() : null;
                if (s.getDeliveryMethod() == DeliveryMethod.HLS
                        && (mime == null || mime.isEmpty() || !mime.toLowerCase(Locale.US).contains("mpegurl"))) {
                    mime = MimeTypes.APPLICATION_M3U8;
                }
                addUniqueCandidate(out, s.getContent(), mime);
            }
        }
        addUniqueCandidate(out, info.getHlsUrl(), MimeTypes.APPLICATION_M3U8);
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
            call.reject("Missing stream URL");
            return;
        }
        final String trimmedUrl = url.trim();
        double startAtSec = call.getDouble("startAtSec", 0.0);
        String titleOverride = call.getString("titleOverride", "");
        String uploaderOverride = call.getString("uploader", "");
        String thumbOverride = call.getString("thumbnailUrl", "");
        Boolean isDirectParam = call.getBoolean("isDirectStream", false);
        Boolean isLiveParam = call.getBoolean("isLive", null);
        final boolean isDirect = Boolean.TRUE.equals(isDirectParam) || isDirectStreamUrl(trimmedUrl);
        final int seq = ++requestSeq;

        requestNotificationsIfNeeded();
        isBuffering = true;

        if (isDirect) {
            final boolean isLive = isLiveParam != null
                    ? isLiveParam
                    : !isStaticAudioFileExtension(trimmedUrl);
            String fallbackHost = "";
            try {
                String parsedHost = Uri.parse(trimmedUrl).getHost();
                if (parsedHost != null) fallbackHost = parsedHost;
            } catch (Exception ignored) {
            }
            final String directTitle = (titleOverride != null && !titleOverride.trim().isEmpty())
                    ? titleOverride.trim()
                    : (isLive ? "Live Radio" : (!fallbackHost.isEmpty() ? fallbackHost : "Audio Stream"));
            final String directUploader = (uploaderOverride != null && !uploaderOverride.trim().isEmpty())
                    ? uploaderOverride.trim()
                    : (!fallbackHost.isEmpty() ? fallbackHost : "Direct Stream");
            final String directThumb = thumbOverride != null ? thumbOverride.trim() : "";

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
                    currentSourceMode = "stream";
                    currentTrackId = trimmedUrl;
                    currentArtworkPath = "";
                    currentVideoId = "";
                    currentTitle = directTitle;
                    currentUploader = directUploader;
                    currentThumbnailUrl = directThumb;
                    currentDurationSec = 0L;
                    currentIsLive = isLive;
                    hasActiveTrack = true;
                    isBuffering = true;

                    fallbackCandidate = null;
                    fallbackAttempted = true;
                    pendingStartAtMs = (!isLive && startAtSec > 0.0) ? (long) (startAtSec * 1000.0) : 0L;
                    currentMediaId = trimmedUrl;

                    MediaMetadata.Builder metaBuilder = new MediaMetadata.Builder()
                            .setTitle(directTitle)
                            .setArtist(directUploader)
                            .setAlbumTitle("Focus OS");
                    if (!directThumb.isEmpty()) {
                        metaBuilder.setArtworkUri(Uri.parse(directThumb));
                    }
                    currentMediaMetadata = metaBuilder.build();

                    MediaItem directItem = MediaItem.fromUri(trimmedUrl)
                            .buildUpon()
                            .setMediaId(currentMediaId)
                            .setMediaMetadata(currentMediaMetadata)
                            .build();

                    attachedPlayer.setRepeatMode(Player.REPEAT_MODE_OFF);
                    attachedPlayer.setMediaItem(directItem);
                    applyVolumeLocked(attachedPlayer);
                    if (pendingStartAtMs > 0L) {
                        attachedPlayer.seekTo(pendingStartAtMs);
                    }
                    attachedPlayer.prepare();
                    attachedPlayer.setPlayWhenReady(true);
                    startPolling();
                    emitStateChange(false);

                    JSObject result = new JSObject();
                    result.put("videoId", "");
                    result.put("title", directTitle);
                    result.put("uploader", directUploader);
                    result.put("durationSec", 0L);
                    result.put("isLive", isLive);
                    result.put("thumbnailUrl", directThumb);
                    result.put("chapters", new JSArray());
                    result.put("isDirectStream", true);
                    call.resolve(result);
                });
            }, errMsg -> {
                isBuffering = false;
                call.reject(errMsg);
            });
            return;
        }

        final boolean isSoundCloud = isSoundCloudUrl(trimmedUrl);

        // User-initiated YouTube/SoundCloud extraction (IPv4 fallback retry applies to YouTube only)
        executor.execute(() -> {
            try {
                OkHttpDownloader.initContext(getContext());
                OkHttpDownloader.ensureInitialized();
                StreamInfo info;
                if (isSoundCloud) {
                    info = StreamInfo.getInfo(ServiceList.SoundCloud, trimmedUrl);
                } else {
                    try {
                        info = StreamInfo.getInfo(ServiceList.YouTube, trimmedUrl);
                    } catch (Exception firstError) {
                        if (seq != requestSeq || !isIpv4RetryableError(firstError)) {
                            throw firstError;
                        }
                        OkHttpDownloader.setForceIpv4(true);
                        try {
                            info = StreamInfo.getInfo(ServiceList.YouTube, trimmedUrl);
                        } finally {
                            OkHttpDownloader.setForceIpv4(false);
                        }
                    }
                }
                if (seq != requestSeq) {
                    call.resolve(new JSObject().put("cancelled", true));
                    return;
                }

                StreamType type = info.getStreamType();
                boolean isLive = type == StreamType.LIVE_STREAM || type == StreamType.AUDIO_LIVE_STREAM;
                List<ResolvedMedia> candidates = isSoundCloud
                        ? selectSoundCloudCandidates(info)
                        : selectPlayableCandidates(info, isLive);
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
                        : (info.getName() != null ? info.getName() : (isSoundCloud ? "SoundCloud Track" : "YouTube Stream"));
                String uploader = info.getUploaderName() != null
                        ? info.getUploaderName()
                        : (isSoundCloud ? "SoundCloud" : "YouTube");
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
                        currentSourceMode = "stream";
                        currentTrackId = videoId;
                        currentArtworkPath = "";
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
                        currentMediaId = videoId.isEmpty() ? trimmedUrl : videoId;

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

                        attachedPlayer.setRepeatMode(Player.REPEAT_MODE_OFF);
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
                        if (isSoundCloud) {
                            result.put("source", "soundcloud");
                        }
                        call.resolve(result);
                    });
                }, errMsg -> {
                    isBuffering = false;
                    call.reject(errMsg);
                });
            } catch (Exception e) {
                if (seq == requestSeq) isBuffering = false;
                boolean botCheck = !isSoundCloud && isBotCheckOrSignInError(e);
                String friendly = botCheck
                        ? "YouTube requires sign-in to confirm you're not a bot"
                        : toUserFriendlyError(e, isSoundCloud
                                ? "Failed to extract SoundCloud stream — tap Retry"
                                : "Failed to extract YouTube stream — tap Retry");
                JSObject errPayload = new JSObject();
                errPayload.put("message", friendly);
                if (botCheck) {
                    errPayload.put("code", "BOT_CHECK");
                }
                errPayload.put("videoId", currentVideoId != null ? currentVideoId : "");
                notifyListeners("error", errPayload);
                if (botCheck) {
                    call.reject(friendly, "BOT_CHECK");
                } else {
                    call.reject(friendly);
                }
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
            currentSourceMode = "";
            currentTrackId = "";
            currentArtworkPath = "";
            currentMediaMetadata = null;
            currentVideoId = null;
            currentTitle = "";
            currentUploader = "";
            currentThumbnailUrl = "";
            currentDurationSec = 0L;
            currentIsLive = false;
            if (attachedPlayer != null) {
                attachedPlayer.setPlayWhenReady(false);
                attachedPlayer.stop();
                attachedPlayer.clearMediaItems();
            }
            FocusAudioService.dismissNotificationIfIdle();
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

    @PluginMethod
    public void setRepeatMode(PluginCall call) {
        boolean loop = Boolean.TRUE.equals(call.getBoolean("loop", true));
        mainHandler.post(() -> {
            if (attachedPlayer != null) {
                attachedPlayer.setRepeatMode(loop ? Player.REPEAT_MODE_ONE : Player.REPEAT_MODE_OFF);
            }
            call.resolve();
        });
    }

    @PluginMethod
    public void setLoopMode(PluginCall call) {
        boolean repeatOne = Boolean.TRUE.equals(call.getBoolean("repeatOne", false));
        mainHandler.post(() -> {
            if (attachedPlayer != null) {
                attachedPlayer.setRepeatMode(repeatOne ? Player.REPEAT_MODE_ONE : Player.REPEAT_MODE_OFF);
            }
            call.resolve(new JSObject().put("repeatOne", repeatOne));
        });
    }

    @PluginMethod
    public void playAsset(PluginCall call) {
        String rawPath = call.getString("assetPath", "");
        if (rawPath == null || rawPath.trim().isEmpty()) {
            call.reject("Missing assetPath");
            return;
        }
        String clean = rawPath.trim().replace('\\', '/');
        while (clean.startsWith("./")) clean = clean.substring(2);
        while (clean.startsWith("/")) clean = clean.substring(1);
        if (clean.startsWith("public/")) clean = clean.substring("public/".length());
        if (clean.isEmpty() || clean.contains("..")) {
            call.reject("Invalid assetPath");
            return;
        }
        final String cleanRelativePath = clean;
        final String uriStr = "asset:///public/" + cleanRelativePath;
        final String title = safeNonEmpty(call.getString("title", ""), "Focus OS Audio");
        final String artist = safeNonEmpty(call.getString("artist", ""), "Focus OS");
        final String trackId = safeNonEmpty(call.getString("trackId", ""), cleanRelativePath);
        final boolean loop = !Boolean.FALSE.equals(call.getBoolean("loop", true));
        final int seq = ++requestSeq;

        requestNotificationsIfNeeded();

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
                currentSourceMode = "builtin";
                currentTrackId = trackId;
                currentArtworkPath = "";
                currentVideoId = null;
                currentTitle = title;
                currentUploader = artist;
                currentThumbnailUrl = "";
                currentDurationSec = 0L;
                currentIsLive = false;
                hasActiveTrack = true;
                isBuffering = true;
                fallbackCandidate = null;
                fallbackAttempted = false;
                pendingStartAtMs = 0L;
                currentMediaId = trackId;

                currentMediaMetadata = new MediaMetadata.Builder()
                        .setTitle(title)
                        .setArtist(artist)
                        .setAlbumTitle("Focus OS")
                        .build();

                MediaItem item = new MediaItem.Builder()
                        .setMediaId(currentMediaId)
                        .setUri(Uri.parse(uriStr))
                        .setMediaMetadata(currentMediaMetadata)
                        .build();

                attachedPlayer.setRepeatMode(loop ? Player.REPEAT_MODE_ONE : Player.REPEAT_MODE_OFF);
                attachedPlayer.setMediaItem(item);
                applyVolumeLocked(attachedPlayer);
                attachedPlayer.prepare();
                attachedPlayer.setPlayWhenReady(true);
                startPolling();
                emitStateChange(false);

                JSObject res = new JSObject();
                res.put("ok", true);
                res.put("uri", uriStr);
                call.resolve(res);
            });
        }, errMsg -> {
            isBuffering = false;
            call.reject(errMsg);
        });
    }

    @PluginMethod
    public void pickLocalAudioFiles(PluginCall call) {
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType("audio/*");
        intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
        intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        try {
            startActivityForResult(call, intent, "handlePickLocalAudioResult");
        } catch (Exception e) {
            call.reject(toUserFriendlyError(e, "Could not open file picker"));
        }
    }

    @ActivityCallback
    private void handlePickLocalAudioResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        if (result == null || result.getResultCode() != Activity.RESULT_OK || result.getData() == null) {
            JSObject res = new JSObject();
            res.put("tracks", new JSArray());
            res.put("cancelled", true);
            call.resolve(res);
            return;
        }
        Intent data = result.getData();
        List<Uri> uris = new ArrayList<>();
        if (data.getClipData() != null) {
            int count = data.getClipData().getItemCount();
            for (int i = 0; i < count; i++) {
                Uri u = data.getClipData().getItemAt(i).getUri();
                if (u != null) uris.add(u);
            }
        } else if (data.getData() != null) {
            uris.add(data.getData());
        }
        if (uris.isEmpty()) {
            JSObject res = new JSObject();
            res.put("tracks", new JSArray());
            res.put("cancelled", true);
            call.resolve(res);
            return;
        }

        final Context appCtx = getContext().getApplicationContext();
        localIoExecutor.execute(() -> {
            JSArray tracks = new JSArray();
            File audioDir = new File(appCtx.getFilesDir(), DIR_LOCAL_AUDIO);
            File artDir = new File(appCtx.getFilesDir(), DIR_LOCAL_ART);
            if (!audioDir.exists()) //noinspection ResultOfMethodCallIgnored
                audioDir.mkdirs();
            if (!artDir.exists()) //noinspection ResultOfMethodCallIgnored
                artDir.mkdirs();

            ContentResolver resolver = appCtx.getContentResolver();
            long now = System.currentTimeMillis();
            for (int i = 0; i < uris.size(); i++) {
                Uri uri = uris.get(i);
                try {
                    String displayName = resolveDisplayName(resolver, uri);
                    String mimeType = resolver.getType(uri);
                    String ext = resolveExtension(displayName, mimeType);
                    String rand = UUID.randomUUID().toString().replace("-", "").substring(0, 6);
                    String id = "local_" + now + "_" + i + "_" + rand;
                    File dest = new File(audioDir, id + "." + ext);

                    try (InputStream in = resolver.openInputStream(uri);
                         FileOutputStream out = new FileOutputStream(dest)) {
                        if (in == null) continue;
                        byte[] buf = new byte[16 * 1024];
                        int len;
                        while ((len = in.read(buf)) != -1) {
                            out.write(buf, 0, len);
                        }
                        out.flush();
                    }

                    if (!dest.exists() || dest.length() == 0L) {
                        //noinspection ResultOfMethodCallIgnored
                        dest.delete();
                        continue;
                    }

                    JSObject meta = extractAudioMetadata(dest, displayName, id, artDir);
                    meta.put("id", id);
                    meta.put("filePath", dest.getAbsolutePath());
                    meta.put("mimeType", safeNonEmpty(mimeType, "audio/mpeg"));
                    meta.put("size", dest.length());
                    meta.put("addedAt", now + i);
                    tracks.put(meta);
                } catch (Exception ignored) {
                }
            }

            JSObject res = new JSObject();
            res.put("tracks", tracks);
            res.put("cancelled", false);
            call.resolve(res);
        });
    }

    @PluginMethod
    public void stageLocalBase64(PluginCall call) {
        String rawId = call.getString("id", "");
        String filename = call.getString("filename", "track.mp3");
        String base64Data = call.getString("base64Data", "");
        if (rawId == null || rawId.trim().isEmpty() || base64Data == null || base64Data.trim().isEmpty()) {
            call.reject("Missing id or base64Data");
            return;
        }
        String sanitizedId = rawId.trim().replaceAll("[^a-zA-Z0-9_\\-]", "_");
        if (sanitizedId.isEmpty()) sanitizedId = "local_" + System.currentTimeMillis();
        final String id = sanitizedId;
        final String safeName = safeNonEmpty(filename, id + ".mp3");
        final Context appCtx = getContext().getApplicationContext();

        localIoExecutor.execute(() -> {
            try {
                File audioDir = new File(appCtx.getFilesDir(), DIR_LOCAL_AUDIO);
                File artDir = new File(appCtx.getFilesDir(), DIR_LOCAL_ART);
                if (!audioDir.exists()) //noinspection ResultOfMethodCallIgnored
                    audioDir.mkdirs();
                if (!artDir.exists()) //noinspection ResultOfMethodCallIgnored
                    artDir.mkdirs();

                String payload = base64Data.trim();
                int commaIdx = payload.indexOf(',');
                String mimeHint = "";
                if (commaIdx > 0 && payload.startsWith("data:")) {
                    String header = payload.substring(5, commaIdx);
                    int semiIdx = header.indexOf(';');
                    mimeHint = semiIdx > 0 ? header.substring(0, semiIdx) : header;
                    payload = payload.substring(commaIdx + 1);
                }

                byte[] bytes = Base64.decode(payload, Base64.DEFAULT);
                String ext = resolveExtension(safeName, mimeHint);
                File dest = new File(audioDir, id + "." + ext);
                try (FileOutputStream out = new FileOutputStream(dest)) {
                    out.write(bytes);
                    out.flush();
                }

                JSObject meta = extractAudioMetadata(dest, safeName, id, artDir);
                meta.put("id", id);
                meta.put("filePath", dest.getAbsolutePath());
                meta.put("mimeType", safeNonEmpty(mimeHint, "audio/mpeg"));
                meta.put("size", dest.length());
                call.resolve(meta);
            } catch (Exception e) {
                call.reject(toUserFriendlyError(e, "Could not stage local audio"));
            }
        });
    }

    @PluginMethod
    public void playLocalFile(PluginCall call) {
        String filePath = call.getString("filePath", "");
        if (filePath == null || filePath.trim().isEmpty()) {
            call.reject("Missing filePath");
            return;
        }
        final File audioFile = new File(filePath.trim());
        if (!audioFile.exists() || !audioFile.isFile()) {
            call.reject("Local audio file not found");
            return;
        }
        final String title = safeNonEmpty(call.getString("title", ""), cleanFilenameTitle(audioFile.getName()));
        final String artist = safeNonEmpty(call.getString("artist", ""), "Local Audio");
        final String artworkPath = call.getString("artworkPath", "");
        final String trackId = safeNonEmpty(call.getString("trackId", ""), audioFile.getName());
        final boolean loop = Boolean.TRUE.equals(call.getBoolean("loop", true));
        final int seq = ++requestSeq;

        requestNotificationsIfNeeded();

        localIoExecutor.execute(() -> {
            byte[] artBytes = null;
            String validArtPath = "";
            if (artworkPath != null && !artworkPath.trim().isEmpty()) {
                File artFile = new File(artworkPath.trim());
                if (artFile.exists() && artFile.isFile() && artFile.length() <= 2 * 1024 * 1024) {
                    artBytes = readFileBytes(artFile);
                    if (artBytes != null && artBytes.length > 0) {
                        validArtPath = artFile.getAbsolutePath();
                    }
                }
            }
            final byte[] finalArtBytes = artBytes;
            final String finalArtPath = validArtPath;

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
                    currentSourceMode = "local";
                    currentTrackId = trackId;
                    currentArtworkPath = finalArtPath;
                    currentVideoId = null;
                    currentTitle = title;
                    currentUploader = artist;
                    currentThumbnailUrl = "";
                    currentDurationSec = 0L;
                    currentIsLive = false;
                    hasActiveTrack = true;
                    isBuffering = true;
                    fallbackCandidate = null;
                    fallbackAttempted = false;
                    pendingStartAtMs = 0L;
                    currentMediaId = trackId;

                    MediaMetadata.Builder metaBuilder = new MediaMetadata.Builder()
                            .setTitle(title)
                            .setArtist(artist)
                            .setAlbumTitle("Focus OS");
                    if (finalArtBytes != null && finalArtBytes.length > 0) {
                        metaBuilder.setArtworkData(finalArtBytes, MediaMetadata.PICTURE_TYPE_FRONT_COVER);
                    }
                    currentMediaMetadata = metaBuilder.build();

                    MediaItem item = new MediaItem.Builder()
                            .setMediaId(currentMediaId)
                            .setUri(Uri.fromFile(audioFile))
                            .setMediaMetadata(currentMediaMetadata)
                            .build();

                    attachedPlayer.setRepeatMode(loop ? Player.REPEAT_MODE_ONE : Player.REPEAT_MODE_OFF);
                    attachedPlayer.setMediaItem(item);
                    applyVolumeLocked(attachedPlayer);
                    attachedPlayer.prepare();
                    attachedPlayer.setPlayWhenReady(true);
                    startPolling();
                    emitStateChange(false);

                    call.resolve(new JSObject().put("ok", true));
                });
            }, errMsg -> {
                isBuffering = false;
                call.reject(errMsg);
            });
        });
    }

    @PluginMethod
    public void deleteLocalFile(PluginCall call) {
        String filePath = call.getString("filePath", "");
        String artworkPath = call.getString("artworkPath", "");
        Context appCtx = getContext().getApplicationContext();
        File audioDir = new File(appCtx.getFilesDir(), DIR_LOCAL_AUDIO);
        File artDir = new File(appCtx.getFilesDir(), DIR_LOCAL_ART);

        boolean deletedAudio = safeDeleteInDir(filePath, audioDir);
        boolean deletedArtwork = safeDeleteInDir(artworkPath, artDir);

        JSObject res = new JSObject();
        res.put("deletedAudio", deletedAudio);
        res.put("deletedArtwork", deletedArtwork);
        call.resolve(res);
    }

    @PluginMethod
    public void loginYouTube(PluginCall call) {
        Activity activity = getActivity();
        if (activity == null || activity.isFinishing() || activity.isDestroyed()) {
            call.resolve(new JSObject().put("signedIn", false));
            return;
        }
        activity.runOnUiThread(() -> {
            if (activity.isFinishing() || activity.isDestroyed()) {
                call.resolve(new JSObject().put("signedIn", false));
                return;
            }
            new YouTubeAuthDialog(activity, signedIn ->
                    call.resolve(new JSObject().put("signedIn", signedIn))
            ).show();
        });
    }

    @PluginMethod
    public void logoutYouTube(PluginCall call) {
        Context ctx = getContext();
        if (ctx != null) {
            ctx.getApplicationContext()
                    .getSharedPreferences(YouTubeAuthDialog.PREFS_NAME, Context.MODE_PRIVATE)
                    .edit()
                    .remove(YouTubeAuthDialog.KEY_YT_AUTH_COOKIE)
                    .apply();
        }
        Runnable clearAndResolve = () -> {
            try {
                CookieManager cookieManager = CookieManager.getInstance();
                cookieManager.removeAllCookies(null);
                cookieManager.flush();
            } catch (Throwable ignored) {
            }
            call.resolve(new JSObject().put("signedIn", false));
        };
        Activity activity = getActivity();
        if (activity != null && !activity.isFinishing() && !activity.isDestroyed()) {
            activity.runOnUiThread(clearAndResolve);
        } else {
            clearAndResolve.run();
        }
    }

    @PluginMethod
    public void getYouTubeAuthStatus(PluginCall call) {
        boolean signedIn = false;
        Context ctx = getContext();
        if (ctx != null) {
            String cookie = ctx.getApplicationContext()
                    .getSharedPreferences(YouTubeAuthDialog.PREFS_NAME, Context.MODE_PRIVATE)
                    .getString(YouTubeAuthDialog.KEY_YT_AUTH_COOKIE, "");
            signedIn = cookie != null && !cookie.trim().isEmpty();
        }
        call.resolve(new JSObject().put("signedIn", signedIn));
    }

    @PluginMethod
    public void searchSoundCloud(PluginCall call) {
        String query = call.getString("query", "");
        if (query == null || query.trim().isEmpty()) {
            call.reject("Missing search query");
            return;
        }
        final String trimmedQuery = query.trim();
        Integer limitParam = call.getInt("limit", 15);
        final int limit = Math.max(1, Math.min(25, limitParam != null ? limitParam : 15));

        executor.execute(() -> {
            try {
                OkHttpDownloader.initContext(getContext());
                OkHttpDownloader.ensureInitialized();
                SearchExtractor extractor = ServiceList.SoundCloud.getSearchExtractor(trimmedQuery);
                extractor.fetchPage();
                List<InfoItem> items = extractor.getInitialPage().getItems();
                JSArray results = new JSArray();
                if (items != null) {
                    for (InfoItem rawItem : items) {
                        if (results.length() >= limit) break;
                        if (!(rawItem instanceof StreamInfoItem)) continue;
                        StreamInfoItem item = (StreamInfoItem) rawItem;
                        long duration = item.getDuration();
                        if (duration <= 0L) continue;
                        String itemUrl = item.getUrl();
                        if (itemUrl == null || itemUrl.trim().isEmpty()) continue;

                        String artwork = "";
                        List<Image> thumbnails = item.getThumbnails();
                        if (thumbnails != null && !thumbnails.isEmpty()) {
                            Image firstThumb = thumbnails.get(0);
                            if (firstThumb != null && firstThumb.getUrl() != null) {
                                artwork = firstThumb.getUrl();
                            }
                        }

                        String id = Integer.toHexString(itemUrl.hashCode());
                        JSObject obj = new JSObject();
                        obj.put("id", id);
                        obj.put("title", item.getName() != null ? item.getName() : "");
                        obj.put("artist", item.getUploaderName() != null ? item.getUploaderName() : "");
                        obj.put("url", itemUrl);
                        obj.put("duration", duration);
                        obj.put("artwork", artwork);
                        obj.put("source", "soundcloud");
                        results.put(obj);
                    }
                }
                call.resolve(new JSObject().put("results", results));
            } catch (SearchExtractor.NothingFoundException ignored) {
                call.resolve(new JSObject().put("results", new JSArray()));
            } catch (Exception e) {
                call.reject(toUserFriendlyError(e, "SoundCloud search failed"));
            }
        });
    }

    private static boolean safeDeleteInDir(@Nullable String path, @NonNull File allowedDir) {
        if (path == null || path.trim().isEmpty()) return false;
        try {
            File target = new File(path.trim()).getCanonicalFile();
            File base = allowedDir.getCanonicalFile();
            String basePrefix = base.getPath() + File.separator;
            if (!target.getPath().startsWith(basePrefix)) return false;
            return target.exists() && target.delete();
        } catch (Exception ignored) {
            return false;
        }
    }

    private static JSObject extractAudioMetadata(@NonNull File audioFile, @Nullable String fallbackName,
                                                 @NonNull String id, @NonNull File artDir) {
        String title = "";
        String artist = "";
        double durationSec = 0.0;
        String artworkPath = "";

        MediaMetadataRetriever mmr = new MediaMetadataRetriever();
        try {
            mmr.setDataSource(audioFile.getAbsolutePath());
            String t = mmr.extractMetadata(MediaMetadataRetriever.METADATA_KEY_TITLE);
            if (t != null && !t.trim().isEmpty()) title = t.trim();

            String a = mmr.extractMetadata(MediaMetadataRetriever.METADATA_KEY_ARTIST);
            if (a == null || a.trim().isEmpty()) {
                a = mmr.extractMetadata(MediaMetadataRetriever.METADATA_KEY_ALBUMARTIST);
            }
            if (a != null && !a.trim().isEmpty()) artist = a.trim();

            String dStr = mmr.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION);
            if (dStr != null && !dStr.trim().isEmpty()) {
                try {
                    long dMs = Long.parseLong(dStr.trim());
                    if (dMs > 0) durationSec = Math.round(dMs / 100.0) / 10.0;
                } catch (NumberFormatException ignored) {
                }
            }

            byte[] pic = mmr.getEmbeddedPicture();
            if (pic != null && pic.length > 0) {
                artworkPath = saveScaledArtwork(pic, new File(artDir, id + ".jpg"));
            }
        } catch (Exception ignored) {
        } finally {
            try {
                mmr.release();
            } catch (Exception ignored) {
            }
        }

        if (title.isEmpty()) title = cleanFilenameTitle(fallbackName);
        if (title.length() > 100) title = title.substring(0, 100).trim();
        if (artist.isEmpty()) artist = "Local Audio";
        if (artist.length() > 80) artist = artist.substring(0, 80).trim();

        JSObject meta = new JSObject();
        meta.put("title", title);
        meta.put("artist", artist);
        meta.put("durationSec", durationSec);
        meta.put("artworkPath", artworkPath);
        return meta;
    }

    private static String saveScaledArtwork(@NonNull byte[] raw, @NonNull File outFile) {
        Bitmap sampled = null;
        Bitmap scaled = null;
        try {
            BitmapFactory.Options bounds = new BitmapFactory.Options();
            bounds.inJustDecodeBounds = true;
            BitmapFactory.decodeByteArray(raw, 0, raw.length, bounds);
            if (bounds.outWidth <= 0 || bounds.outHeight <= 0) return "";

            int sampleSize = 1;
            int maxDim = Math.max(bounds.outWidth, bounds.outHeight);
            while ((maxDim / sampleSize) > MAX_ART_PX * 2) {
                sampleSize *= 2;
            }

            BitmapFactory.Options opts = new BitmapFactory.Options();
            opts.inSampleSize = sampleSize;
            sampled = BitmapFactory.decodeByteArray(raw, 0, raw.length, opts);
            if (sampled == null) return "";

            int w = sampled.getWidth();
            int h = sampled.getHeight();
            Bitmap target = sampled;
            if (w > MAX_ART_PX || h > MAX_ART_PX) {
                float scale = Math.min((float) MAX_ART_PX / w, (float) MAX_ART_PX / h);
                int nw = Math.max(1, Math.round(w * scale));
                int nh = Math.max(1, Math.round(h * scale));
                scaled = Bitmap.createScaledBitmap(sampled, nw, nh, true);
                target = scaled;
            }

            try (FileOutputStream fos = new FileOutputStream(outFile)) {
                if (target.compress(Bitmap.CompressFormat.JPEG, 90, fos)) {
                    fos.flush();
                    return outFile.getAbsolutePath();
                }
            }
        } catch (Throwable ignored) {
        } finally {
            if (scaled != null && scaled != sampled) scaled.recycle();
            if (sampled != null) sampled.recycle();
        }
        return "";
    }

    @Nullable
    private static byte[] readFileBytes(@NonNull File file) {
        try (FileInputStream fis = new FileInputStream(file);
             ByteArrayOutputStream bos = new ByteArrayOutputStream()) {
            byte[] buf = new byte[8192];
            int n;
            while ((n = fis.read(buf)) != -1) {
                bos.write(buf, 0, n);
            }
            return bos.toByteArray();
        } catch (Exception ignored) {
            return null;
        }
    }

    private static String resolveDisplayName(@NonNull ContentResolver resolver, @NonNull Uri uri) {
        Cursor c = null;
        try {
            c = resolver.query(uri, new String[]{OpenableColumns.DISPLAY_NAME}, null, null, null);
            if (c != null && c.moveToFirst()) {
                int idx = c.getColumnIndex(OpenableColumns.DISPLAY_NAME);
                if (idx >= 0) {
                    String name = c.getString(idx);
                    if (name != null && !name.trim().isEmpty()) return name.trim();
                }
            }
        } catch (Exception ignored) {
        } finally {
            if (c != null) c.close();
        }
        String last = uri.getLastPathSegment();
        return safeNonEmpty(last, "Untitled Audio.mp3");
    }

    private static String resolveExtension(@Nullable String filename, @Nullable String mimeType) {
        if (filename != null) {
            int dot = filename.lastIndexOf('.');
            if (dot >= 0 && dot < filename.length() - 1) {
                String ext = filename.substring(dot + 1).toLowerCase(Locale.US).replaceAll("[^a-z0-9]", "");
                if (!ext.isEmpty() && ext.length() <= 6) return ext;
            }
        }
        if (mimeType != null && !mimeType.trim().isEmpty()) {
            String ext = MimeTypeMap.getSingleton().getExtensionFromMimeType(mimeType.trim().toLowerCase(Locale.US));
            if (ext != null && !ext.isEmpty()) return ext.replaceAll("[^a-z0-9]", "");
        }
        return "mp3";
    }

    private static String cleanFilenameTitle(@Nullable String raw) {
        String name = safeNonEmpty(raw, "Untitled Audio");
        int slash = Math.max(name.lastIndexOf('/'), name.lastIndexOf('\\'));
        if (slash >= 0 && slash < name.length() - 1) name = name.substring(slash + 1);
        int dot = name.lastIndexOf('.');
        if (dot > 0) name = name.substring(0, dot);
        name = name.replace('_', ' ').replaceAll("\\s+", " ").trim();
        return name.isEmpty() ? "Untitled Audio" : name;
    }

    private static String safeNonEmpty(@Nullable String val, @NonNull String fallback) {
        if (val == null) return fallback;
        String t = val.trim();
        return t.isEmpty() ? fallback : t;
    }
}
