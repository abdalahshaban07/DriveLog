package io.github.abdalahshaban07.drivelog;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.view.View;
import android.widget.RemoteViews;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * The car on the home screen. It only prints the texts the app left for it, so it never
 * opens the database and never works anything out.
 */
public class CarWidget extends AppWidgetProvider {

    private static final String PREFS = "car_widget";
    private static final String TEXTS = "texts";

    /** What src/app/pwa/glance.ts wrote, or null when there is no car. */
    static void show(Context context, String texts) {
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString(TEXTS, texts).apply();
        AppWidgetManager manager = AppWidgetManager.getInstance(context);
        // Null on the few devices without home screen widgets.
        if (manager != null) {
            int[] ids = manager.getAppWidgetIds(new ComponentName(context, CarWidget.class));
            if (ids.length > 0) {
                manager.updateAppWidget(ids, views(context, texts));
            }
        }
    }

    @Override
    public void onUpdate(Context context, AppWidgetManager manager, int[] ids) {
        String texts = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(TEXTS, null);
        manager.updateAppWidget(ids, views(context, texts));
    }

    private static RemoteViews views(Context context, String texts) {
        JSONObject t = null;
        try {
            t = texts == null ? null : new JSONObject(texts);
        } catch (JSONException e) {
            // Shown as if the app was never opened. The next opening writes it again.
        }
        int layout = t == null ? R.layout.car_widget : t.optBoolean("rtl") ? R.layout.car_widget_rtl : R.layout.car_widget_ltr;
        RemoteViews views = new RemoteViews(context.getPackageName(), layout);
        if (t != null) {
            views.setViewVisibility(R.id.widget_figures, View.VISIBLE);
            views.setTextViewText(R.id.widget_title, t.optString("title"));
            views.setTextViewText(R.id.widget_add, t.optString("add"));
            views.setTextViewText(R.id.widget_average, t.optString("average"));
            views.setTextViewText(R.id.widget_average_label, t.optString("averageLabel"));
            views.setTextViewText(R.id.widget_month, t.optString("month"));
            views.setTextViewText(R.id.widget_month_label, t.optString("monthLabel"));
            views.setTextViewText(R.id.widget_next, t.optString("next"));
        }
        views.setOnClickPendingIntent(android.R.id.background, open(context, 0, null));
        views.setOnClickPendingIntent(R.id.widget_add, open(context, 1, t == null ? null : "/fill-up"));
        return views;
    }

    /** The same intent as the icon's shortcuts, so the app has one way in. */
    private static PendingIntent open(Context context, int code, String page) {
        Intent intent = new Intent(context, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        if (page == null) {
            intent.setAction(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER);
        } else {
            intent.setAction(Intent.ACTION_VIEW).setData(Uri.parse("https://localhost")).putExtra("shortcutId", page);
        }
        return PendingIntent.getActivity(
            context,
            code,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
    }
}
