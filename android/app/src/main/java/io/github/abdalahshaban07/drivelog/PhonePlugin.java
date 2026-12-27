package io.github.abdalahshaban07.drivelog;

import android.content.Intent;
import android.net.Uri;
import android.provider.Settings;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import org.json.JSONException;

/** The native half of src/app/core/phone.ts. */
@CapacitorPlugin(name = "Phone")
public class PhonePlugin extends Plugin {

    @PluginMethod
    public void openAppSettings(PluginCall call) {
        Uri app = Uri.fromParts("package", getContext().getPackageName(), null);
        Intent intent = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, app);
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        getContext().startActivity(intent);
        call.resolve();
    }

    @PluginMethod
    public void watchPrices(PluginCall call) {
        PriceJob.configure(getContext(), call.getData());
        call.resolve();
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
