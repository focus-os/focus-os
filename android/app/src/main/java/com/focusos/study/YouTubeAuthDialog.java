package com.focusos.study;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.Dialog;
import android.content.Context;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.ColorDrawable;
import android.net.Uri;
import android.os.Build;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.webkit.CookieManager;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;

import java.util.Locale;

/**
 * Optional dark-themed modal WebView dialog for signing in to YouTube
 * and persisting the resulting session cookie to SharedPreferences.
 */
public class YouTubeAuthDialog {

    public static final String PREFS_NAME = "focus_os_native_prefs";
    public static final String KEY_YT_AUTH_COOKIE = "yt_auth_cookie";

    private static final String LOGIN_URL = "https://m.youtube.com";
    private static final String COOKIE_URL = "https://www.youtube.com";

    public interface AuthCallback {
        void onResult(boolean signedIn);
    }

    private final Activity activity;
    private final Context appContext;
    private final AuthCallback callback;

    @Nullable
    private Dialog dialog;
    @Nullable
    private WebView webView;
    private boolean resultDelivered = false;
    private boolean webViewDestroyed = false;

    public YouTubeAuthDialog(@NonNull Activity activity, @NonNull AuthCallback callback) {
        this.activity = activity;
        this.appContext = activity.getApplicationContext();
        this.callback = callback;
    }

    @SuppressLint("SetJavaScriptEnabled")
    public void show() {
        if (activity.isFinishing() || activity.isDestroyed()) {
            deliverResult(false);
            return;
        }

        try {
            Dialog d = new Dialog(activity, android.R.style.Theme_Black_NoTitleBar);
            d.setCancelable(true);
            d.setCanceledOnTouchOutside(false);
            this.dialog = d;

            LinearLayout root = new LinearLayout(activity);
            root.setOrientation(LinearLayout.VERTICAL);
            root.setBackgroundColor(Color.BLACK);
            root.setLayoutParams(new ViewGroup.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT,
                    ViewGroup.LayoutParams.MATCH_PARENT
            ));

            // Keep top bar clear of system bars / cutouts and WebView clear of IME.
            ViewCompat.setOnApplyWindowInsetsListener(root, (v, insets) -> {
                Insets bars = insets.getInsets(
                        WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout()
                );
                Insets ime = insets.getInsets(WindowInsetsCompat.Type.ime());
                int bottom = Math.max(bars.bottom, ime.bottom);
                v.setPadding(bars.left, bars.top, bars.right, bottom);
                return WindowInsetsCompat.CONSUMED;
            });

            // Minimal OLED top bar with Cancel and Done actions.
            LinearLayout topBar = new LinearLayout(activity);
            topBar.setOrientation(LinearLayout.HORIZONTAL);
            topBar.setGravity(Gravity.CENTER_VERTICAL);
            topBar.setBackgroundColor(Color.BLACK);
            int barHeight = dpToPx(52);
            topBar.setLayoutParams(new LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT,
                    barHeight
            ));

            Button cancelBtn = createBarButton("Cancel", false);
            cancelBtn.setOnClickListener(v -> dismissWithResult(false));

            TextView titleView = new TextView(activity);
            titleView.setText("YouTube Sign-In");
            titleView.setTextColor(Color.WHITE);
            titleView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15);
            titleView.setTypeface(Typeface.DEFAULT_BOLD);
            titleView.setGravity(Gravity.CENTER);
            LinearLayout.LayoutParams titleParams = new LinearLayout.LayoutParams(
                    0,
                    ViewGroup.LayoutParams.WRAP_CONTENT,
                    1f
            );
            titleView.setLayoutParams(titleParams);

            Button doneBtn = createBarButton("Done", true);
            doneBtn.setOnClickListener(v -> {
                if (!tryCaptureAndSaveAuthCookie()) {
                    dismissWithResult(false);
                }
            });

            topBar.addView(cancelBtn);
            topBar.addView(titleView);
            topBar.addView(doneBtn);

            View divider = new View(activity);
            divider.setBackgroundColor(Color.parseColor("#222222"));
            divider.setLayoutParams(new LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT,
                    Math.max(1, dpToPx(1))
            ));

            WebView wv = new WebView(activity);
            wv.setBackgroundColor(Color.BLACK);
            wv.setLayoutParams(new LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT,
                    0,
                    1f
            ));
            this.webView = wv;

            WebSettings settings = wv.getSettings();
            settings.setJavaScriptEnabled(true);
            settings.setDomStorageEnabled(true);

            CookieManager cookieManager = CookieManager.getInstance();
            cookieManager.setAcceptCookie(true);
            cookieManager.setAcceptThirdPartyCookies(wv, true);

            wv.setWebViewClient(new WebViewClient() {
                @Override
                public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                    if (request == null || request.getUrl() == null) return false;
                    Uri uri = request.getUrl();
                    String scheme = uri.getScheme();
                    if (scheme == null) return false;
                    String lower = scheme.toLowerCase(Locale.ROOT);
                    return !("http".equals(lower) || "https".equals(lower));
                }

                @Override
                public void onPageFinished(WebView view, String url) {
                    super.onPageFinished(view, url);
                    if (!resultDelivered) {
                        tryCaptureAndSaveAuthCookie();
                    }
                }
            });

            root.addView(topBar);
            root.addView(divider);
            root.addView(wv);

            d.setContentView(root);
            d.setOnDismissListener(ignored -> {
                destroyWebView();
                deliverResult(false);
            });

            Window window = d.getWindow();
            if (window != null) {
                window.setLayout(
                        ViewGroup.LayoutParams.MATCH_PARENT,
                        ViewGroup.LayoutParams.MATCH_PARENT
                );
                window.setBackgroundDrawable(new ColorDrawable(Color.BLACK));
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
                    window.setStatusBarColor(Color.BLACK);
                    window.setNavigationBarColor(Color.BLACK);
                }
            }

            d.show();
            ViewCompat.requestApplyInsets(root);
            wv.loadUrl(LOGIN_URL);
        } catch (Throwable ignored) {
            destroyWebView();
            safeDismissDialog();
            deliverResult(false);
        }
    }

    private Button createBarButton(@NonNull String label, boolean bold) {
        Button button = new Button(activity);
        button.setText(label);
        button.setAllCaps(false);
        button.setTextColor(Color.WHITE);
        button.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15);
        button.setTypeface(bold ? Typeface.DEFAULT_BOLD : Typeface.DEFAULT);
        button.setBackgroundColor(Color.TRANSPARENT);
        button.setStateListAnimator(null);
        button.setMinimumWidth(0);
        button.setMinWidth(0);
        int padH = dpToPx(16);
        int minH = dpToPx(48);
        button.setMinimumHeight(minH);
        button.setMinHeight(minH);
        button.setPadding(padH, 0, padH, 0);
        button.setGravity(Gravity.CENTER);
        button.setLayoutParams(new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT,
                ViewGroup.LayoutParams.MATCH_PARENT
        ));
        return button;
    }

    private boolean tryCaptureAndSaveAuthCookie() {
        if (resultDelivered) return true;
        try {
            CookieManager cookieManager = CookieManager.getInstance();
            String cookie = cookieManager.getCookie(COOKIE_URL);
            if (hasAuthCookie(cookie)) {
                appContext
                        .getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
                        .edit()
                        .putString(KEY_YT_AUTH_COOKIE, cookie)
                        .apply();
                cookieManager.flush();
                dismissWithResult(true);
                return true;
            }
        } catch (Throwable ignored) {
            return false;
        }
        return false;
    }

    static boolean hasAuthCookie(@Nullable String cookie) {
        if (cookie == null || cookie.trim().isEmpty()) return false;
        String[] parts = cookie.split(";");
        for (String part : parts) {
            String trimmed = part.trim();
            if (trimmed.startsWith("SID=")
                    || trimmed.startsWith("SAPISID=")
                    || trimmed.startsWith("__Secure-1PSID=")) {
                int eq = trimmed.indexOf('=');
                if (eq >= 0 && eq < trimmed.length() - 1) {
                    return true;
                }
            }
        }
        return false;
    }

    private void dismissWithResult(boolean signedIn) {
        if (resultDelivered) return;
        resultDelivered = true;
        safeDismissDialog();
        callback.onResult(signedIn);
    }

    private void safeDismissDialog() {
        Dialog d = this.dialog;
        this.dialog = null;
        if (d != null) {
            try {
                if (d.isShowing()) {
                    d.dismiss();
                    return;
                }
            } catch (Throwable ignored) {
            }
        }
        destroyWebView();
    }

    private void deliverResult(boolean signedIn) {
        if (resultDelivered) return;
        resultDelivered = true;
        callback.onResult(signedIn);
    }

    private void destroyWebView() {
        if (webViewDestroyed) return;
        webViewDestroyed = true;
        WebView wv = this.webView;
        this.webView = null;
        if (wv == null) return;
        try {
            wv.stopLoading();
            wv.setWebViewClient(new WebViewClient());
            ViewGroup parent = wv.getParent() instanceof ViewGroup
                    ? (ViewGroup) wv.getParent()
                    : null;
            if (parent != null) {
                parent.removeView(wv);
            }
            wv.clearHistory();
            wv.removeAllViews();
            wv.destroy();
        } catch (Throwable ignored) {
        }
    }

    private int dpToPx(int dp) {
        return Math.round(TypedValue.applyDimension(
                TypedValue.COMPLEX_UNIT_DIP,
                dp,
                activity.getResources().getDisplayMetrics()
        ));
    }
}
