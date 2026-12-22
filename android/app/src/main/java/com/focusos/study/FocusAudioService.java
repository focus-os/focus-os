package com.focusos.study;

import android.app.PendingIntent;
import android.content.Intent;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;
import androidx.annotation.OptIn;
import androidx.media3.common.AudioAttributes;
import androidx.media3.common.C;
import androidx.media3.common.ForwardingPlayer;
import androidx.media3.common.Player;
import androidx.media3.common.util.UnstableApi;
import androidx.media3.datasource.okhttp.OkHttpDataSource;
import androidx.media3.exoplayer.ExoPlayer;
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory;
import androidx.media3.session.MediaSession;
import androidx.media3.session.MediaSessionService;

import java.util.HashMap;
import java.util.Map;

@OptIn(markerClass = UnstableApi.class)
public class FocusAudioService extends MediaSessionService {

    public interface MediaActionListener {
        void onMediaAction(@NonNull String action);
    }

    private static volatile MediaActionListener actionListener;
    private static volatile ExoPlayer activePlayer;

    private ExoPlayer exoPlayer;
    private MediaSession mediaSession;

    public static void setMediaActionListener(@Nullable MediaActionListener listener) {
        actionListener = listener;
    }

    @Nullable
    public static ExoPlayer getActivePlayer() {
        return activePlayer;
    }

    @Override
    public void onCreate() {
        super.onCreate();

        Map<String, String> defaultHeaders = new HashMap<>();
        defaultHeaders.put("User-Agent", OkHttpDownloader.USER_AGENT);
        defaultHeaders.put("Origin", "https://www.youtube.com");
        defaultHeaders.put("Referer", "https://www.youtube.com/");
        defaultHeaders.put("Accept-Language", OkHttpDownloader.ACCEPT_LANGUAGE);

        OkHttpDataSource.Factory okHttpDataSourceFactory =
                new OkHttpDataSource.Factory(OkHttpDownloader.getSharedClient())
                        .setUserAgent(OkHttpDownloader.USER_AGENT)
                        .setDefaultRequestProperties(defaultHeaders);

        AudioAttributes audioAttributes = new AudioAttributes.Builder()
                .setUsage(C.USAGE_MEDIA)
                .setContentType(C.AUDIO_CONTENT_TYPE_MUSIC)
                .build();

        exoPlayer = new ExoPlayer.Builder(this)
                .setMediaSourceFactory(new DefaultMediaSourceFactory(okHttpDataSourceFactory))
                // handleAudioFocus = false lets WebView Nature & Focus Noise layers
                // play simultaneously underneath YouTube audio without Android ducking/pausing either bus.
                .setAudioAttributes(audioAttributes, false)
                .setHandleAudioBecomingNoisy(true)
                .setWakeMode(C.WAKE_MODE_NETWORK)
                .build();

        activePlayer = exoPlayer;

        ForwardingPlayer sessionPlayer = new ForwardingPlayer(exoPlayer) {
            @NonNull
            @Override
            public Player.Commands getAvailableCommands() {
                return super.getAvailableCommands().buildUpon()
                        .add(Player.COMMAND_SEEK_TO_NEXT)
                        .add(Player.COMMAND_SEEK_TO_PREVIOUS)
                        .add(Player.COMMAND_SEEK_TO_NEXT_MEDIA_ITEM)
                        .add(Player.COMMAND_SEEK_TO_PREVIOUS_MEDIA_ITEM)
                        .build();
            }

            @Override
            public boolean isCommandAvailable(int command) {
                if (command == Player.COMMAND_SEEK_TO_NEXT
                        || command == Player.COMMAND_SEEK_TO_PREVIOUS
                        || command == Player.COMMAND_SEEK_TO_NEXT_MEDIA_ITEM
                        || command == Player.COMMAND_SEEK_TO_PREVIOUS_MEDIA_ITEM) {
                    return true;
                }
                return super.isCommandAvailable(command);
            }

            @Override
            public void seekToNext() {
                dispatchAction("next");
            }

            @Override
            public void seekToNextMediaItem() {
                dispatchAction("next");
            }

            @Override
            public void seekToPrevious() {
                dispatchAction("previous");
            }

            @Override
            public void seekToPreviousMediaItem() {
                dispatchAction("previous");
            }
        };

        Intent openIntent = new Intent(this, MainActivity.class);
        openIntent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent sessionActivity = PendingIntent.getActivity(
                this,
                0,
                openIntent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        mediaSession = new MediaSession.Builder(this, sessionPlayer)
                .setSessionActivity(sessionActivity)
                .build();
    }

    private void dispatchAction(@NonNull String action) {
        MediaActionListener listener = actionListener;
        if (listener != null) {
            listener.onMediaAction(action);
        }
    }

    @Nullable
    @Override
    public MediaSession onGetSession(@NonNull MediaSession.ControllerInfo controllerInfo) {
        return mediaSession;
    }

    @Override
    public void onTaskRemoved(@Nullable Intent rootIntent) {
        Player player = mediaSession != null ? mediaSession.getPlayer() : null;
        if (player == null || !player.getPlayWhenReady() || player.getMediaItemCount() == 0
                || player.getPlaybackState() == Player.STATE_ENDED) {
            stopSelf();
        }
    }

    @Override
    public void onDestroy() {
        if (mediaSession != null) {
            mediaSession.release();
            mediaSession = null;
        }
        if (exoPlayer != null) {
            exoPlayer.release();
            if (activePlayer == exoPlayer) activePlayer = null;
            exoPlayer = null;
        }
        super.onDestroy();
    }
}
