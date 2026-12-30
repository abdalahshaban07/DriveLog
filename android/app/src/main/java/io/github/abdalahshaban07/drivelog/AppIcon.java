package io.github.abdalahshaban07.drivelog;

import android.content.ComponentName;
import android.content.Context;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.content.pm.ShortcutInfo;
import android.content.pm.ShortcutManager;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;

/**
 * The icon of the day. Each one is an activity-alias in the manifest, and one of them is on.
 * Never take an alias out of the manifest: a phone that has it on would lose the app's icon.
 */
final class AppIcon {

    static final List<String> ALL = Arrays.asList(
        Seasons.NONE,
        "christmas",
        "ramadan",
        "fitr",
        "spring",
        "adha",
        "mawlid",
        "october"
    );

    private AppIcon() {}

    static boolean followsSeasons(Context context) {
        return prefs(context).getBoolean("on", true);
    }

    static void followSeasons(Context context, boolean on) {
        prefs(context).edit().putBoolean("on", on).apply();
    }

    static boolean isRight(Context context) {
        return isOn(context, wanted(context));
    }

    /** Only with the app closed: Android takes an app off the screen when its icon goes. */
    static void change(Context context) {
        String name = wanted(context);
        if (isOn(context, name)) {
            return;
        }
        // The new one first, so there is no moment without an icon.
        turn(context, name, true);
        keepShortcuts(context, icon(context, name));
        for (String other : ALL) {
            if (!other.equals(name) && isOn(context, other)) {
                turn(context, other, false);
            }
        }
    }

    /** The long-press menu belongs to an icon, and Android drops it when that icon goes. */
    private static void keepShortcuts(Context context, ComponentName icon) {
        ShortcutManager manager = context.getSystemService(ShortcutManager.class);
        List<ShortcutInfo> moved = new ArrayList<>();
        for (ShortcutInfo shortcut : manager.getDynamicShortcuts()) {
            moved.add(new ShortcutInfo.Builder(context, shortcut.getId()).setActivity(icon).build());
        }
        if (!moved.isEmpty()) {
            manager.updateShortcuts(moved);
        }
    }

    private static String wanted(Context context) {
        return followsSeasons(context) ? Seasons.of(LocalDate.now()) : Seasons.NONE;
    }

    private static boolean isOn(Context context, String name) {
        int state = context.getPackageManager().getComponentEnabledSetting(icon(context, name));
        return state == PackageManager.COMPONENT_ENABLED_STATE_DEFAULT
            ? Seasons.NONE.equals(name)
            : state == PackageManager.COMPONENT_ENABLED_STATE_ENABLED;
    }

    private static void turn(Context context, String name, boolean on) {
        int state = on
            ? PackageManager.COMPONENT_ENABLED_STATE_ENABLED
            : PackageManager.COMPONENT_ENABLED_STATE_DISABLED;
        context
            .getPackageManager()
            .setComponentEnabledSetting(icon(context, name), state, PackageManager.DONT_KILL_APP);
    }

    private static ComponentName icon(Context context, String name) {
        return new ComponentName(context, context.getPackageName() + ".icon." + name);
    }

    private static SharedPreferences prefs(Context context) {
        return context.getSharedPreferences("app-icon", Context.MODE_PRIVATE);
    }
}
