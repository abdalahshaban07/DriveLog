package io.github.abdalahshaban07.drivelog;

import android.content.Intent;
import android.content.res.Configuration;
import android.os.Bundle;
import androidx.activity.EdgeToEdge;
import androidx.core.splashscreen.SplashScreen;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        // Opened again from the recent apps, or rebuilt by Android: the photo, reminder or
        // shortcut that started it the first time was already dealt with.
        boolean fromRecents = (getIntent().getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0;
        if (fromRecents || savedInstanceState != null) {
            setIntent(new Intent(Intent.ACTION_MAIN));
        }
        // Android 11 and older draw the splash only when the app asks.
        SplashScreen.installSplashScreen(this);
        // Plugins that live in this project register before the bridge starts.
        registerPlugin(RecordsPlugin.class);
        registerPlugin(PhonePlugin.class);
        registerPlugin(VoicePlugin.class);
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
    }

    /**
     * Dark mode switched while the app is open. The page asks this theme whether it is
     * light, and it asks inside super, so the theme has to be the new one before that.
     */
    @Override
    public void onConfigurationChanged(Configuration newConfig) {
        getTheme().applyStyle(R.style.AppTheme_NoActionBar, true);
        super.onConfigurationChanged(newConfig);
    }
}
