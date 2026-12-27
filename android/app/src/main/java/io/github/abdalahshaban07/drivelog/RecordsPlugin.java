package io.github.abdalahshaban07.drivelog;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import org.json.JSONException;

/** The native half of src/app/data/sqlite-store.ts. */
@CapacitorPlugin(name = "Records")
public class RecordsPlugin extends Plugin {

    private RecordsDb db;

    @Override
    public void load() {
        db = new RecordsDb(getContext());
    }

    @Override
    protected void handleOnDestroy() {
        db.close();
    }

    @PluginMethod
    public synchronized void getAll(PluginCall call) {
        String store = call.getString("store");
        if (store == null) {
            call.reject("store is missing");
            return;
        }
        try {
            JSObject result = new JSObject();
            result.put("rows", new JSArray(db.getAll(store)));
            call.resolve(result);
        } catch (RuntimeException e) {
            call.reject("could not read " + store, e);
        }
    }

    @PluginMethod
    public synchronized void write(PluginCall call) {
        JSArray ops = call.getArray("ops");
        if (ops == null) {
            call.reject("ops is missing");
            return;
        }
        try {
            db.write(ops);
            call.resolve();
        } catch (JSONException | RuntimeException e) {
            call.reject("nothing was saved", e);
        }
    }

    /** Only after the user chose to restore: the old file stays on the phone. */
    @PluginMethod
    public synchronized void reset(PluginCall call) {
        try {
            db.setAside();
            call.resolve();
        } catch (RuntimeException e) {
            call.reject("could not start again", e);
        }
    }
}
