package io.github.abdalahshaban07.drivelog;

import android.appwidget.AppWidgetManager;
import android.content.ComponentName;
import android.content.Intent;
import android.content.res.Configuration;
import android.graphics.Color;
import android.net.Uri;
import android.provider.Settings;
import android.view.View;
import android.view.Window;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.IOException;
import org.json.JSONException;

/** The native half of src/app/core/phone.ts. */
@CapacitorPlugin(name = "Phone")
public class PhonePlugin extends Plugin {

    private Integer barColor;
    private boolean darkPage;

    @Override
    public void load() {
        // Also for a download that Android started by itself while the app is open.
        WebUpdate.watch((done, total) -> {
            JSObject at = new JSObject();
            at.put("done", done);
            at.put("total", total);
            notifyListeners("pagesProgress", at);
        });
    }

    @Override
    protected void handleOnDestroy() {
        WebUpdate.watch((done, total) -> {});
        super.handleOnDestroy();
    }

    @PluginMethod
    public void paintBars(PluginCall call) {
        int color = Color.parseColor(call.getString("color", "#0b0d10"));
        boolean dark = call.getBoolean("dark", true);
        getActivity().runOnUiThread(() -> {
            barColor = color;
            darkPage = dark;
            paintBars();
            call.resolve();
        });
    }

    private void paintBars() {
        Window window = getActivity().getWindow();
        WindowInsetsControllerCompat bars = WindowCompat.getInsetsController(window, window.getDecorView());
        bars.setAppearanceLightStatusBars(!darkPage);
        bars.setAppearanceLightNavigationBars(!darkPage);
        window.getDecorView().setBackgroundColor(barColor);
    }

    @PluginMethod
    public void nightMode(PluginCall call) {
        call.resolve(night(getContext().getResources().getConfiguration()));
    }

    private static JSObject night(Configuration config) {
        int mode = config.uiMode & Configuration.UI_MODE_NIGHT_MASK;
        JSObject result = new JSObject();
        result.put("on", mode == Configuration.UI_MODE_NIGHT_YES);
        return result;
    }

    @Override
    protected void handleOnConfigurationChanged(Configuration newConfig) {
        super.handleOnConfigurationChanged(newConfig);
        // The page's own media query keeps the answer it had when the app opened.
        notifyListeners("nightMode", night(newConfig));
        if (barColor != null) {
            // Capacitor repaints in its own post(), so this one goes after it.
            View view = getActivity().getWindow().getDecorView();
            view.post(() -> view.post(this::paintBars));
        }
    }

    /** Called by the script in index.html, before the app's own code is loaded. */
    @PluginMethod
    public void pageIsThere(PluginCall call) {
        ((MainActivity) getActivity()).pageIsThere();
        call.resolve();
    }

    @PluginMethod
    public void openAppSettings(PluginCall call) {
        Uri app = Uri.fromParts("package", getContext().getPackageName(), null);
        Intent intent = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, app);
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        getContext().startActivity(intent);
        call.resolve();
    }

    @PluginMethod
    public void fromStore(PluginCall call) {
        String installer = getContext().getPackageManager().getInstallerPackageName(getContext().getPackageName());
        JSObject result = new JSObject();
        result.put("fromStore", "com.android.vending".equals(installer));
        call.resolve(result);
    }

    @PluginMethod
    public void watchPrices(PluginCall call) {
        PriceJob.configure(getContext(), call.getData());
        call.resolve();
    }

    @PluginMethod
    public void showWidget(PluginCall call) {
        JSObject texts = call.getObject("texts");
        CarWidget.show(getContext(), texts == null ? null : texts.toString());
        call.resolve();
    }

    @PluginMethod
    public void addWidget(PluginCall call) {
        AppWidgetManager manager = AppWidgetManager.getInstance(getContext());
        boolean asked =
            manager != null &&
            manager.isRequestPinAppWidgetSupported() &&
            manager.requestPinAppWidget(new ComponentName(getContext(), CarWidget.class), null, null);
        JSObject result = new JSObject();
        result.put("asked", asked);
        call.resolve(result);
    }

    /** Reads the switch, and sets it when the call says so. The icon follows once the app is closed. */
    @PluginMethod
    public void seasonIcon(PluginCall call) {
        Boolean on = call.getBoolean("on");
        if (on != null) {
            AppIcon.followSeasons(getContext(), on);
        }
        JSObject result = new JSObject();
        result.put("on", AppIcon.followsSeasons(getContext()));
        call.resolve(result);
    }

    @PluginMethod
    public void pages(PluginCall call) {
        call.resolve(pages());
    }

    private JSObject pages() {
        JSObject result = new JSObject();
        result.put("build", WebUpdate.build(getContext()));
        result.put("ready", WebUpdate.ready(getContext()));
        return result;
    }

    @PluginMethod
    public void pagesAreFine(PluginCall call) {
        WebUpdate.areFine(getContext());
        call.resolve();
    }

    /** With `ifDue` it asks at most once in a while. */
    @PluginMethod
    public void lookForPages(PluginCall call) {
        boolean ifDue = call.getBoolean("ifDue", false);
        new Thread(() -> {
            try {
                if (!ifDue || WebUpdate.isTimeToLook(getContext())) {
                    WebUpdate.look(getContext());
                }
                call.resolve(pages());
            } catch (IOException e) {
                call.reject("could not look for new pages", e);
            }
        }).start();
    }

    @PluginMethod
    public void openNewPages(PluginCall call) {
        call.resolve();
        getActivity().runOnUiThread(() -> ((MainActivity) getActivity()).openUpdate());
    }

    @PluginMethod
    public void toldPrices(PluginCall call) {
        try {
            JSObject result = new JSObject();
            result.put("prices", new JSObject(PriceJob.told(getContext())));
            call.resolve(result);
        } catch (JSONException e) {
            call.reject("could not read the last prices", e);
        }
    }
}
