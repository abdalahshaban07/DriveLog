package io.github.abdalahshaban07.drivelog;

import android.os.Bundle;
import androidx.activity.EdgeToEdge;
import androidx.core.splashscreen.SplashScreen;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        // Android 11 and older draw the splash only when the app asks.
        SplashScreen.installSplashScreen(this);
        // Plugins that live in this project register before the bridge starts.
        registerPlugin(RecordsPlugin.class);
        registerPlugin(PhonePlugin.class);
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
    }
}
