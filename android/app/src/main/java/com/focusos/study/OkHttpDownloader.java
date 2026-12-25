package com.focusos.study;

import android.content.Context;
import android.content.SharedPreferences;

import androidx.annotation.NonNull;

import org.schabi.newpipe.extractor.NewPipe;
import org.schabi.newpipe.extractor.downloader.Downloader;
import org.schabi.newpipe.extractor.downloader.Request;
import org.schabi.newpipe.extractor.downloader.Response;
import org.schabi.newpipe.extractor.exceptions.ReCaptchaException;

import java.io.IOException;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.TimeUnit;

import okhttp3.Dns;
import okhttp3.Interceptor;
import okhttp3.MediaType;
import okhttp3.OkHttpClient;
import okhttp3.RequestBody;
import okhttp3.ResponseBody;

public final class OkHttpDownloader extends Downloader {
    public static final String USER_AGENT =
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:140.0) Gecko/20100101 Firefox/140.0";
    public static final String ACCEPT_LANGUAGE = "en-US,en;q=0.9";
    public static final String PREFS_NAME = "focus_os_native_prefs";
    public static final String PREF_YT_AUTH_COOKIE = "yt_auth_cookie";

    private static final Dns IPV4_ONLY_DNS = hostname -> {
        List<InetAddress> addresses = Dns.SYSTEM.lookup(hostname);
        List<InetAddress> ipv4 = new ArrayList<>();
        for (InetAddress address : addresses) {
            if (address instanceof Inet4Address) {
                ipv4.add(address);
            }
        }
        return ipv4.isEmpty() ? addresses : ipv4;
    };

    private static final ThreadLocal<Boolean> FORCE_IPV4 = ThreadLocal.withInitial(() -> Boolean.FALSE);

    private static volatile OkHttpDownloader instance;
    private static volatile boolean initialized = false;
    private static volatile Context appContext;

    private static final Interceptor YT_COOKIE_INTERCEPTOR = chain -> {
        okhttp3.Request original = chain.request();
        if (!isYouTubeOrGoogleVideoHost(original.url().host())) {
            return chain.proceed(original);
        }
        String storedCookie = getStoredYouTubeCookie();
        if (storedCookie.isEmpty()) {
            return chain.proceed(original);
        }
        List<String> existingList = original.headers("Cookie");
        StringBuilder merged = new StringBuilder();
        boolean alreadyContains = false;
        if (existingList != null) {
            for (String value : existingList) {
                if (value == null) continue;
                String trimmed = value.trim();
                if (trimmed.isEmpty()) continue;
                if (trimmed.contains(storedCookie)) alreadyContains = true;
                if (merged.length() > 0) merged.append("; ");
                merged.append(trimmed);
            }
        }
        if (alreadyContains) {
            return chain.proceed(original);
        }
        if (merged.length() > 0) merged.append("; ");
        merged.append(storedCookie);
        okhttp3.Request updated = original.newBuilder()
                .header("Cookie", merged.toString())
                .build();
        return chain.proceed(updated);
    };

    private final OkHttpClient client;
    private final OkHttpClient ipv4Client;

    private OkHttpDownloader() {
        this.client = new OkHttpClient.Builder()
                .connectTimeout(15, TimeUnit.SECONDS)
                .readTimeout(30, TimeUnit.SECONDS)
                .writeTimeout(15, TimeUnit.SECONDS)
                .followRedirects(true)
                .followSslRedirects(true)
                .addNetworkInterceptor(YT_COOKIE_INTERCEPTOR)
                .build();
        this.ipv4Client = this.client.newBuilder()
                .dns(IPV4_ONLY_DNS)
                .build();
    }

    public static synchronized OkHttpDownloader getInstance() {
        if (instance == null) {
            instance = new OkHttpDownloader();
        }
        return instance;
    }

    public static OkHttpClient getSharedClient() {
        return getInstance().client;
    }

    public static OkHttpClient getIpv4Client() {
        return getInstance().ipv4Client;
    }

    public static void initContext(Context context) {
        if (context != null) {
            appContext = context.getApplicationContext();
        }
    }

    public static void setForceIpv4(boolean force) {
        if (force) {
            FORCE_IPV4.set(Boolean.TRUE);
        } else {
            FORCE_IPV4.remove();
        }
    }

    public static boolean isForceIpv4() {
        return Boolean.TRUE.equals(FORCE_IPV4.get());
    }

    public static synchronized void ensureInitialized() {
        if (initialized) return;
        NewPipe.init(getInstance());
        initialized = true;
    }

    private static boolean isYouTubeOrGoogleVideoHost(String host) {
        if (host == null || host.isEmpty()) return false;
        String h = host.toLowerCase(Locale.US);
        return h.equals("youtube.com") || h.endsWith(".youtube.com")
                || h.equals("googlevideo.com") || h.endsWith(".googlevideo.com");
    }

    private static String getStoredYouTubeCookie() {
        Context ctx = appContext;
        if (ctx == null) return "";
        try {
            SharedPreferences prefs = ctx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            String cookie = prefs.getString(PREF_YT_AUTH_COOKIE, "");
            return cookie != null ? cookie.trim() : "";
        } catch (Exception ignored) {
            return "";
        }
    }

    private static boolean hasHeaderIgnoreCase(Map<String, List<String>> headers, String name) {
        if (headers == null) return false;
        for (String key : headers.keySet()) {
            if (key != null && key.equalsIgnoreCase(name)) return true;
        }
        return false;
    }

    private static String findFirstHeaderIgnoreCase(Map<String, List<String>> headers, String name) {
        if (headers == null) return null;
        for (Map.Entry<String, List<String>> e : headers.entrySet()) {
            if (e.getKey() != null && e.getKey().equalsIgnoreCase(name)) {
                List<String> vals = e.getValue();
                if (vals != null && !vals.isEmpty()) return vals.get(0);
            }
        }
        return null;
    }

    @NonNull
    @Override
    public Response execute(@NonNull Request request) throws IOException, ReCaptchaException {
        String httpMethod = request.httpMethod();
        String url = request.url();
        Map<String, List<String>> headers = request.headers();
        byte[] dataToSend = request.dataToSend();

        String contentTypeHeader = findFirstHeaderIgnoreCase(headers, "Content-Type");
        MediaType mediaType = contentTypeHeader != null ? MediaType.parse(contentTypeHeader) : null;

        RequestBody requestBody = null;
        if (dataToSend != null) {
            requestBody = RequestBody.create(dataToSend, mediaType);
        } else if ("POST".equalsIgnoreCase(httpMethod) || "PUT".equalsIgnoreCase(httpMethod)) {
            requestBody = RequestBody.create(new byte[0], mediaType);
        }

        okhttp3.Request.Builder builder = new okhttp3.Request.Builder()
                .method(httpMethod, requestBody)
                .url(url);

        // Apply browser defaults ONLY if caller did not supply them
        if (!hasHeaderIgnoreCase(headers, "User-Agent")) {
            builder.header("User-Agent", USER_AGENT);
        }
        if (!hasHeaderIgnoreCase(headers, "Accept-Language")) {
            builder.header("Accept-Language", ACCEPT_LANGUAGE);
        }

        // Forward all headers (Content-Type, X-YouTube-*, Origin, etc.) intact
        if (headers != null) {
            for (Map.Entry<String, List<String>> entry : headers.entrySet()) {
                String key = entry.getKey();
                List<String> values = entry.getValue();
                if (key == null || values == null || values.isEmpty()) continue;
                if (values.size() > 1) {
                    builder.removeHeader(key);
                    for (String value : values) {
                        if (value != null) builder.addHeader(key, value);
                    }
                } else {
                    String value = values.get(0);
                    if (value != null) builder.header(key, value);
                }
            }
        }

        OkHttpClient activeClient = isForceIpv4() ? ipv4Client : client;
        try (okhttp3.Response response = activeClient.newCall(builder.build()).execute()) {
            if (response.code() == 429) {
                throw new ReCaptchaException("reCaptcha Challenge requested", url);
            }
            ResponseBody body = response.body();
            String responseBody = body != null ? body.string() : "";
            String latestUrl = response.request().url().toString();
            return new Response(
                    response.code(),
                    response.message(),
                    response.headers().toMultimap(),
                    responseBody,
                    latestUrl
            );
        }
    }
}
