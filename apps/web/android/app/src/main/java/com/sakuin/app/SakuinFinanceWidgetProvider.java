package com.sakuin.app;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.os.Build;
import android.os.Bundle;
import android.graphics.RectF;
import android.util.SizeF;
import android.view.View;
import android.content.*;
import android.widget.RemoteViews;
import org.json.JSONObject;
import java.util.*;

public class SakuinFinanceWidgetProvider extends AppWidgetProvider {
    public static final String ACTION_REFRESH = "com.sakuin.app.action.REFRESH";
    public static final String ACTION_PINNED = "com.sakuin.app.action.WIDGET_PINNED";
    public static final String ACTION_QUICK_TRANSACTION = "com.sakuin.app.action.QUICK_TRANSACTION";
    protected int getLayoutResource() { return R.layout.sakuin_finance_widget_medium; }
    protected Class<?> getProviderClass() { return SakuinFinanceWidgetProvider.class; }
    protected boolean isLarge() { return false; }

    @Override public void onUpdate(Context c, AppWidgetManager manager, int[] ids) {
        if (ids == null || ids.length == 0) return;
        final PendingResult pending = goAsync();
        SakuStore.IO.execute(() -> {
            try {
                SakuStore.flush(c);
                JSONObject data = SakuStore.glance(c);
                for (int id : ids) render(c, manager, id, data);
            } finally { if (pending != null) pending.finish(); }
        });
    }
    @Override public void onReceive(Context c, Intent intent) {
        super.onReceive(c, intent);
        String action = intent.getAction();
        if (ACTION_PINNED.equals(action)) {
            AppWidgetManager m = AppWidgetManager.getInstance(c);
            onUpdate(c, m, m.getAppWidgetIds(new ComponentName(c, getProviderClass())));
            c.startActivity(new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_HOME).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
        } else if (ACTION_REFRESH.equals(action) || Intent.ACTION_BOOT_COMPLETED.equals(action) || Intent.ACTION_USER_PRESENT.equals(action)) {
            AppWidgetManager m = AppWidgetManager.getInstance(c);
            onUpdate(c, m, m.getAppWidgetIds(new ComponentName(c, getProviderClass())));
        }
    }
    @Override public void onAppWidgetOptionsChanged(Context c, AppWidgetManager m, int id, Bundle options) {
        JSONObject cached = null;
        try { cached = new JSONObject(SakuStore.prefs(c).getString("glance", "")); } catch (Exception ignored) { }
        render(c, m, id, cached);
    }

    private void render(Context c, AppWidgetManager manager, int id, JSONObject data) {
        Bundle options = manager.getAppWidgetOptions(id);
        ArrayList<SizeF> sizes = Build.VERSION.SDK_INT >= 31 ? options.getParcelableArrayList(AppWidgetManager.OPTION_APPWIDGET_SIZES) : null;
        if (Build.VERSION.SDK_INT >= 31 && sizes != null && !sizes.isEmpty() && sizes.size() <= 16) {
            Map<SizeF, float[]> normalized = new LinkedHashMap<>();
            float area = 0;
            for (SizeF s : sizes) {
                if (s.getWidth() > 0 && s.getHeight() > 0) {
                    float[] safe = normalizeSize(c, s.getWidth(), s.getHeight(), isLarge());
                    normalized.put(s, safe);
                    area += safe[0] * safe[1];
                }
            }
            if (!normalized.isEmpty()) {
                float resolution = resolution(c, area);
                Map<SizeF, RemoteViews> variants = new LinkedHashMap<>();
                for (Map.Entry<SizeF, float[]> entry : normalized.entrySet()) {
                    float[] safe = entry.getValue();
                    variants.put(entry.getKey(), createViews(c, safe[0], safe[1], data, resolution));
                }
                manager.updateAppWidget(id, new RemoteViews(variants));
                return;
            }
        }
        float[] portrait = normalizeSize(
                c,
                size(options, AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, 267),
                size(options, AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT, isLarge() ? 200 : 131),
                isLarge());
        float[] landscape = normalizeSize(
                c,
                size(options, AppWidgetManager.OPTION_APPWIDGET_MAX_WIDTH, Math.round(portrait[0])),
                size(options, AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT, Math.round(portrait[1])),
                isLarge());
        float resolution = resolution(c, portrait[0] * portrait[1] + landscape[0] * landscape[1]);
        // Legacy launchers report portrait=minWidth/maxHeight, landscape=maxWidth/minHeight.
        manager.updateAppWidget(id, new RemoteViews(
                createViews(c, landscape[0], landscape[1], data, resolution),
                createViews(c, portrait[0], portrait[1], data, resolution)));
    }

    private int size(Bundle options, String key, int fallback) { int value = options.getInt(key, fallback); return value > 0 ? value : fallback; }

    private static float[] normalizeSize(Context c, float w, float h, boolean large) {
        android.util.DisplayMetrics display = c.getResources().getDisplayMetrics();
        float density = Math.max(1f, display.density);
        return normalizeSize(w, h, display.widthPixels / density, display.heightPixels / density, density, large);
    }

    /** Guard against OEM launchers (ColorOS/RealmeUI/MIUI) that pass px instead of dp or bogus strip heights. */
    static float[] normalizeSize(float w, float h, float screenWidthDp, float screenHeightDp, float density, boolean large) {
        float fallbackW = 267f;
        float fallbackH = large ? 200f : 131f;
        if (w <= 0f) w = fallbackW;
        if (h <= 0f) h = fallbackH;
        if (density > 1f) {
            if (screenWidthDp > 0f && w > screenWidthDp * 1.15f) w /= density;
            if (screenHeightDp > 0f && h > screenHeightDp * 1.15f) h /= density;
        }
        w = Math.max(w, 160f);
        // Ratios above 4.6:1 (e.g. 320x42dp or a px/dp mix) crush the card into an unreadable sliver.
        float maxRatio = large ? 2.6f : 4.6f;
        if (h < 52f || w / h > maxRatio) {
            h = Math.max(h, w / (large ? 1.6f : 2.35f));
        }
        return new float[] { w, h };
    }

    float resolution(Context c, float area) {
        android.util.DisplayMetrics display = c.getResources().getDisplayMetrics();
        // Bound ALL variants together below the launcher's bitmap memory limit.
        float maxPixels = Math.min(1500000f, display.widthPixels * (float)display.heightPixels * .75f);
        return Math.min(display.density, (float)Math.sqrt(maxPixels / Math.max(1,area)));
    }

    RemoteViews createViews(Context c, float width, float height, JSONObject data, float resolution) {
        boolean login = !SakuStore.loggedIn(c) || SakuStore.prefs(c).getBoolean("auth_expired",false);
        SakuWidgetDrawing art = new SakuWidgetDrawing(c,width,height,isLarge(),login,data,SakuStore.prefs(c).getLong("glance_at",0),resolution);
        RemoteViews views = new RemoteViews(c.getPackageName(),R.layout.sakuin_widget_rendered);
        views.setImageViewBitmap(R.id.widget_art,art.bitmap);
        views.setContentDescription(R.id.widget_art,art.description);
        PendingIntent open = PendingIntent.getActivity(c,100,new Intent(c,MainActivity.class),PendingIntent.FLAG_UPDATE_CURRENT|PendingIntent.FLAG_IMMUTABLE);
        PendingIntent quick = PendingIntent.getActivity(c,101,new Intent(c,QuickEntryActivity.class),PendingIntent.FLAG_UPDATE_CURRENT|PendingIntent.FLAG_IMMUTABLE);
        views.setOnClickPendingIntent(R.id.widget_art,open);
        views.setOnClickPendingIntent(R.id.widget_quick_add_button,login ? open : quick);
        views.setContentDescription(R.id.widget_quick_add_button,login ? "Buka Sakuin" : "Catat cepat");
        position(c,views,R.id.widget_quick_area,art.quick,width,height);
        views.setViewVisibility(R.id.widget_refresh_area,art.refresh.isEmpty() ? View.GONE : View.VISIBLE);
        if (!art.refresh.isEmpty()) {
            position(c,views,R.id.widget_refresh_area,art.refresh,width,height);
            views.setOnClickPendingIntent(R.id.widget_refresh_button,PendingIntent.getBroadcast(c,102,new Intent(c,getProviderClass()).setAction(ACTION_REFRESH),PendingIntent.FLAG_UPDATE_CURRENT|PendingIntent.FLAG_IMMUTABLE));
        }
        return views;
    }

    private void position(Context c, RemoteViews v, int id, RectF rect, float w, float h) {
        float density = c.getResources().getDisplayMetrics().density;
        v.setViewPadding(id,Math.round(rect.left*density),Math.round(rect.top*density),Math.round((w-rect.right)*density),Math.round((h-rect.bottom)*density));
    }
}
