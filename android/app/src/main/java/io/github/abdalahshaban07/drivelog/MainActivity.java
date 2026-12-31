package io.github.abdalahshaban07.drivelog;

import android.content.Intent;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.PowerManager;
import android.os.SystemClock;
import androidx.activity.EdgeToEdge;
import androidx.core.splashscreen.SplashScreen;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    private static final long JUST_LEFT = 10 * 60 * 1000L;
    /** Enough to come straight back from the recent apps. */
    private static final long GONE = 3000;
    /** A page that never says it is there must not keep the start screen. */
    private static final long LONGEST_START = 2000;

    private static boolean visible;
    /** When the app left the screen, or 0 when there is nothing to come back to. */
    private static long leftAt;

    private final Handler handler = new Handler(Looper.getMainLooper());
    private final Runnable changeIcon = this::changeIcon;
    /** The app itself opened the camera, a map or a file list, and expects the user back. */
    private boolean sentAway;
    private volatile boolean pageIsThere;

    /** On the screen, or left a moment ago with something half done. */
    static boolean isInUse() {
        return visible || (leftAt != 0 && SystemClock.elapsedRealtime() - leftAt < JUST_LEFT);
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        // Opened again from the recent apps, or rebuilt by Android: the photo, reminder or
        // shortcut that started it the first time was already dealt with.
        boolean fromRecents = (getIntent().getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0;
        if (fromRecents || savedInstanceState != null) {
            setIntent(new Intent(Intent.ACTION_MAIN));
        }
        // Android 11 and older draw the splash only when the app asks.
        SplashScreen start = SplashScreen.installSplashScreen(this);
        long latest = SystemClock.uptimeMillis() + LONGEST_START;
        // Without this there is an empty screen between Android's start screen and the page's.
        start.setKeepOnScreenCondition(() -> !pageIsThere && SystemClock.uptimeMillis() < latest);
        // Plugins that live in this project register before the bridge starts.
        registerPlugin(RecordsPlugin.class);
        registerPlugin(PhonePlugin.class);
        registerPlugin(VoicePlugin.class);
        WebUpdate.open(this);
        bridgeBuilder.setRouteProcessor(WebUpdate::route);
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
        handler.postDelayed(this::checkPages, WebUpdate.PATIENCE);
        ChoresJob.plan(this);
    }

    /** The start screen of index.html is in the page. */
    void pageIsThere() {
        pageIsThere = true;
    }

    /** Moves on to downloaded pages without waiting for the next start. */
    void openUpdate() {
        WebUpdate.open(this);
        handler.removeCallbacksAndMessages(null);
        handler.postDelayed(this::checkPages, WebUpdate.PATIENCE);
        bridge.reload();
    }

    /** Nobody should have to look at a page that does not start. */
    private void checkPages() {
        if (visible && WebUpdate.giveUp(this)) {
            bridge.reload();
        }
    }

    @Override
    public void startActivityForResult(Intent intent, int requestCode, Bundle options) {
        sentAway = true;
        super.startActivityForResult(intent, requestCode, options);
    }

    /**
     * Android closes the app when its icon goes, so this waits until the user has really left.
     * A phone that only went to sleep shows the app again, and ChoresJob takes care of it later.
     */
    private void changeIcon() {
        if (!visible && getSystemService(PowerManager.class).isInteractive()) {
            AppIcon.change(this);
        }
    }

    @Override
    public void onStart() {
        super.onStart();
        visible = true;
        handler.removeCallbacks(changeIcon);
    }

    @Override
    public void onResume() {
        super.onResume();
        sentAway = false;
    }

    @Override
    public void onStop() {
        super.onStop();
        visible = false;
        leftAt = SystemClock.elapsedRealtime();
        ChoresJob.afterLeaving(this);
        if (!sentAway) {
            handler.postDelayed(changeIcon, GONE);
        }
    }

    @Override
    public void onDestroy() {
        handler.removeCallbacksAndMessages(null);
        leftAt = 0;
        if (isFinishing() && !visible) {
            AppIcon.change(this);
        }
        super.onDestroy();
    }
}
