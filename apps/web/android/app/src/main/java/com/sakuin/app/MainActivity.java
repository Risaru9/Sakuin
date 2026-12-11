package com.sakuin.app;

import android.content.Context;
import android.app.DownloadManager;
import android.content.SharedPreferences;
import android.net.Uri;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import android.view.View;
import android.os.Bundle;
import android.os.Build;
import android.os.Environment;
import android.appwidget.AppWidgetManager;
import android.content.ComponentName;
import android.content.Intent;
import android.app.PendingIntent;
import com.codetrixstudio.capacitor.GoogleAuth.GoogleAuth;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    private static final String PREFS_NAME = "SakuinWidgetPref";
    private static final String KEY_PENDING_QUICK_ACTION = "pending_quick_transaction";

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        androidx.core.splashscreen.SplashScreen.installSplashScreen(this);
        super.onCreate(savedInstanceState);
        SakuNotifications.channels(this);
        SakuNotifications.scheduleWeekly(this);
        registerPlugin(GoogleAuth.class);
        handleWidgetIntent(getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handleWidgetIntent(intent);
    }

    @Override
    public void onStart() {
        super.onStart();
        
        WebView webView = getBridge().getWebView();
        if (webView != null) {
            // Prevent Android 12+ stretch overscroll effect across all WebView menus.
            webView.setOverScrollMode(View.OVER_SCROLL_NEVER);
            webView.addJavascriptInterface(new Object() {
                @JavascriptInterface
                public void saveConfig(String token, String apiUrl) {
                    SharedPreferences sharedPref = getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
                    SharedPreferences.Editor editor = sharedPref.edit();
                    String nextToken = token == null ? "" : token;
                    if (!SakuStore.owner(nextToken).equals(SakuStore.owner(SakuStore.token(MainActivity.this)))) {
                        editor.remove("glance").remove("glance_at").remove("pending_route");
                    }
                    editor.putBoolean("auth_expired", false);
                    editor.putString("api_url", apiUrl);
                    editor.apply();
                    SakuStore.setToken(MainActivity.this, nextToken);

                    SakuNotifications.scheduleWeekly(MainActivity.this);
                    SakuUpdate.scheduleCheck(MainActivity.this);
                    if (!nextToken.isEmpty() && Build.VERSION.SDK_INT >= 33 && !sharedPref.getBoolean("notification_permission_asked", false)) {
                        sharedPref.edit().putBoolean("notification_permission_asked", true).apply();
                        runOnUiThread(() -> androidx.core.app.ActivityCompat.requestPermissions(MainActivity.this, new String[] { android.Manifest.permission.POST_NOTIFICATIONS }, 210));
                    }
                    SakuStore.IO.execute(() -> SakuStore.flush(getApplicationContext()));
                    // Trigger widget update immediately after token/config saved
                    triggerWidgetUpdate();
                }

                @JavascriptInterface
                public void setNotificationPrefs(String json) {
                    try {
                        org.json.JSONObject input = new org.json.JSONObject(json);
                        org.json.JSONObject clean = new org.json.JSONObject();
                        for (String key : new String[] { "budget", "bills", "weekly", "update" }) clean.put(key, input.optBoolean(key, true));
                        SakuStore.prefs(MainActivity.this).edit().putString("notification_prefs", clean.toString()).apply();
                        SakuNotifications.scheduleWeekly(MainActivity.this);
                    } catch (Exception ignored) { }
                }

                @JavascriptInterface
                public String consumePendingRoute() {
                    SharedPreferences p = SakuStore.prefs(MainActivity.this);
                    String route = p.getString("pending_route", "");
                    p.edit().remove("pending_route").apply();
                    return route;
                }

                @JavascriptInterface
                public int getAppVersionCode() {
                    try {
                        return getPackageManager().getPackageInfo(getPackageName(), 0).versionCode;
                    } catch (Exception e) {
                        return -1;
                    }
                }

                @JavascriptInterface
                public String getAppVersionName() {
                    try {
                        return getPackageManager().getPackageInfo(getPackageName(), 0).versionName;
                    } catch (Exception e) {
                        return "unknown";
                    }
                }

                @JavascriptInterface
                public boolean isWidgetPinningSupported() {
                    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
                        return false;
                    }

                    AppWidgetManager appWidgetManager = AppWidgetManager.getInstance(MainActivity.this);
                    return appWidgetManager.isRequestPinAppWidgetSupported();
                }

                @JavascriptInterface
                public String requestPinWidget(String size) {
                    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
                        return "UNSUPPORTED_ANDROID_VERSION";
                    }

                    AppWidgetManager appWidgetManager = AppWidgetManager.getInstance(MainActivity.this);
                    if (!appWidgetManager.isRequestPinAppWidgetSupported()) {
                        return "UNSUPPORTED_LAUNCHER";
                    }

                    // Keep one canonical provider so the widget looks the same on phones
                    // and tablets. The old size argument is kept for APK compatibility.
                    ComponentName widgetComponent = new ComponentName(
                            MainActivity.this, SakuinFinanceWidgetProvider.class);
                    Intent pinnedIntent = new Intent(
                            MainActivity.this, SakuinFinanceWidgetProvider.class);
                    pinnedIntent.setAction(SakuinFinanceWidgetProvider.ACTION_PINNED);
                    PendingIntent successCallback = PendingIntent.getBroadcast(
                            MainActivity.this,
                            2,
                            pinnedIntent,
                            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);

                    boolean requested = appWidgetManager.requestPinAppWidget(widgetComponent, null, successCallback);
                    return requested ? "REQUESTED" : "FAILED";
                }

                @JavascriptInterface
                public String requestPinWidget() {
                    return requestPinWidget("medium");
                }

                @JavascriptInterface
                public boolean consumePendingWidgetQuickAction() {
                    SharedPreferences sharedPref = getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
                    boolean hasPendingAction = sharedPref.getBoolean(KEY_PENDING_QUICK_ACTION, false);
                    if (hasPendingAction) {
                        sharedPref.edit().putBoolean(KEY_PENDING_QUICK_ACTION, false).apply();
                    }

                    return hasPendingAction;
                }
            }, "AndroidWidgetBridge");

            webView.addJavascriptInterface(new Object() {
                @JavascriptInterface
                public String enqueueDownload(String url, String fileName, String mimeType) {
                    try {
                        String apiUrl = SakuStore.prefs(MainActivity.this).getString("api_url", "");
                        if (!isAllowedApiUrl(url, apiUrl)) {
                            return "{\"ok\":false,\"message\":\"URL download tidak diizinkan.\"}";
                        }

                        String token = SakuStore.token(MainActivity.this);
                        if (token.isEmpty()) {
                            return "{\"ok\":false,\"message\":\"Sesi telah berakhir, silakan login kembali.\"}";
                        }

                        String safeFileName = sanitizeExportFileName(fileName);
                        DownloadManager.Request request = new DownloadManager.Request(Uri.parse(url));
                        request.addRequestHeader("Authorization", "Bearer " + token);

                        request.setTitle(safeFileName);
                        request.setDescription("Laporan transaksi Sakuin sedang diunduh");
                        request.setMimeType(mimeType != null && mimeType.trim().length() > 0
                                ? mimeType
                                : "application/octet-stream");
                        request.setNotificationVisibility(
                                DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
                        request.setAllowedOverMetered(true);
                        request.setAllowedOverRoaming(true);
                        request.setDestinationInExternalPublicDir(
                                Environment.DIRECTORY_DOWNLOADS,
                                "Sakuin/" + safeFileName);

                        DownloadManager downloadManager =
                                (DownloadManager) getSystemService(Context.DOWNLOAD_SERVICE);
                        if (downloadManager == null) {
                            return "{\"ok\":false,\"message\":\"Download Manager Android tidak tersedia.\"}";
                        }

                        long downloadId = downloadManager.enqueue(request);
                        return "{\"ok\":true,\"downloadId\":" + downloadId
                                + ",\"path\":\"Download/Sakuin/" + escapeJson(safeFileName) + "\"}";
                    } catch (Exception e) {
                        return "{\"ok\":false,\"message\":\"" + escapeJson(e.getMessage()) + "\"}";
                    }
                }
            }, "AndroidExportBridge");
        }
    }

    @Override
    public void onResume() {
        super.onResume();
        SakuStore.IO.execute(() -> SakuStore.flush(getApplicationContext()));
        // Refresh widget data every time the app comes to foreground
        triggerWidgetUpdate();
    }

    private void triggerWidgetUpdate() {
        AppWidgetManager appWidgetManager = AppWidgetManager.getInstance(this);
        triggerWidgetUpdate(appWidgetManager, SakuinFinanceWidgetProvider.class);
    }

    private void triggerWidgetUpdate(AppWidgetManager appWidgetManager, Class<?> providerClass) {
        ComponentName widgetComponent = new ComponentName(this, providerClass);
        int[] appWidgetIds = appWidgetManager.getAppWidgetIds(widgetComponent);
        if (appWidgetIds == null || appWidgetIds.length == 0) {
            return;
        }

        Intent updateIntent = new Intent(this, providerClass);
        updateIntent.setAction(AppWidgetManager.ACTION_APPWIDGET_UPDATE);
        updateIntent.putExtra(AppWidgetManager.EXTRA_APPWIDGET_IDS, appWidgetIds);
        sendBroadcast(updateIntent);
    }

    private String sanitizeExportFileName(String fileName) {
        String fallback = "sakuin-transactions.xlsx";
        String value = fileName != null && fileName.trim().length() > 0 ? fileName.trim() : fallback;
        value = value.replaceAll("[\\\\/:*?\"<>|\\x00-\\x1F]", "-");
        value = value.replaceAll("\\s+", "-");
        value = value.replaceAll("-+", "-");
        value = value.replaceAll("^-|-$", "");

        return value.length() > 0 ? value : fallback;
    }

    private String escapeJson(String value) {
        if (value == null) {
            return "";
        }

        return value
                .replace("\\", "\\\\")
                .replace("\"", "\\\"")
                .replace("\n", "\\n")
                .replace("\r", "\\r");
    }

    private boolean isAllowedApiUrl(String downloadUrl, String apiUrl) {
        try {
            Uri download = Uri.parse(downloadUrl);
            Uri api = Uri.parse(apiUrl);
            if (download.getHost() == null || api.getHost() == null) return false;
            if (!download.getHost().equalsIgnoreCase(api.getHost())) return false;
            if (download.getPort() != api.getPort()) return false;
            if (!download.getScheme().equalsIgnoreCase(api.getScheme())) return false;
            return "https".equalsIgnoreCase(download.getScheme())
                    || ("http".equalsIgnoreCase(download.getScheme())
                    && ("localhost".equalsIgnoreCase(download.getHost())
                    || "127.0.0.1".equals(download.getHost())));
        } catch (Exception ignored) {
            return false;
        }
    }

    private void handleWidgetIntent(Intent intent) {
        if (intent != null) {
            String route = intent.getStringExtra("saku_route");
            if (route != null && route.startsWith("/") && !route.startsWith("//")) {
                SakuStore.prefs(this).edit().putString("pending_route", route).apply();
                intent.removeExtra("saku_route");
                WebView web = getBridge() == null ? null : getBridge().getWebView();
                if (web != null) web.post(() -> web.evaluateJavascript("window.dispatchEvent(new CustomEvent('sakuin:native-route'))", null));
            }
        }
        if (intent == null || !SakuinFinanceWidgetProvider.ACTION_QUICK_TRANSACTION.equals(intent.getAction())) {
            return;
        }

        SharedPreferences sharedPref = getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        sharedPref.edit().putBoolean(KEY_PENDING_QUICK_ACTION, true).apply();
        notifyWebViewAboutWidgetQuickAction();
    }

    private void notifyWebViewAboutWidgetQuickAction() {
        try {
            WebView webView = getBridge() != null ? getBridge().getWebView() : null;
            if (webView == null) {
                return;
            }

            webView.post(() -> webView.evaluateJavascript(
                    "window.dispatchEvent(new CustomEvent('sakuin:widget-quick-transaction'))",
                    null));
        } catch (Exception ignored) {
            // The web layer also polls the bridge when it regains focus.
        }
    }
}
