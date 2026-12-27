package io.github.abdalahshaban07.drivelog;

import android.os.Bundle;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        // Plugins that live in this project register before the bridge starts.
        registerPlugin(RecordsPlugin.class);
        registerPlugin(PhonePlugin.class);
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
    }
}
