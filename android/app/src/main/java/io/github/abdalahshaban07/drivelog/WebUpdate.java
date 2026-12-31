package io.github.abdalahshaban07.drivelog;

import android.content.Context;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.util.Base64;
import android.util.Log;
import androidx.core.content.pm.PackageInfoCompat;
import com.getcapacitor.CapConfig;
import com.getcapacitor.ProcessedRoute;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileNotFoundException;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.security.PublicKey;
import java.security.cert.CertificateFactory;
import java.util.Locale;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * New pages for the app without a new APK. scripts/web-update.mjs makes them, signed with the
 * key of the APK, and they wait here until the app opens again. Pages that do not start are
 * given up, and the ones before them come back.
 *
 * What is Android's own (this folder, the plugins) still needs an APK. Both sides carry a
 * fingerprint of that part, and pages made for another one are left alone.
 */
final class WebUpdate {

    /** How long new pages may take to say that they are fine. */
    static final long PATIENCE = 60 * 1000L;

    private static final String TAG = "WebUpdate";
    private static final long BETWEEN_LOOKS = 15 * 60 * 1000L;
    private static final int MAX_NOTE = 64 * 1024;
    private static final long MAX_PAGES = 60L * 1024 * 1024;
    private static final Object LOOKING = new Object();

    /** The pages on the screen now, or null for the ones inside the APK. */
    private static volatile File pages;
    /** Told how far a download is, while the app is open. */
    private static volatile Progress progress = (done, total) -> {};

    /** Bytes that are here, out of all of them. */
    interface Progress {
        void at(long done, long total);
    }

    private WebUpdate() {}

    static void watch(Progress watcher) {
        progress = watcher;
    }

    /** Before the page loads: moves on to downloaded pages, or back from broken ones. */
    static synchronized void open(Context context) {
        SharedPreferences prefs = prefs(context);
        int active = prefs.getInt("active", 0);
        int before = prefs.getInt("before", 0);
        int ready = prefs.getInt("ready", 0);
        int bad = prefs.getInt("bad", 0);
        int tries = prefs.getInt("tries", 0);
        // A new APK brings its own pages. Older ones, or ones for other native code, are over.
        if (!nativeCode(context).equals(prefs.getString("native", ""))) {
            active = before = ready = 0;
        }
        int apk = apkBuild(context);
        active = usable(context, active, apk);
        before = usable(context, before, apk);
        ready = usable(context, ready, apk);
        boolean proven = active == 0 || prefs.getBoolean("proven", false);
        // Twice, because the first time may just have been closed at once.
        if (!proven && ++tries > 2) {
            bad = Math.max(bad, active);
            active = before;
            before = 0;
            proven = true;
        }
        if (ready > active && ready > bad) {
            if (proven) {
                before = active;
            }
            active = ready;
            proven = false;
            tries = 1;
        }
        prefs
            .edit()
            .putInt("active", active)
            .putInt("before", before)
            .putInt("ready", 0)
            .putInt("bad", bad)
            .putInt("tries", tries)
            .putBoolean("proven", proven)
            // Saved before the page runs: it may be the one that takes the app down.
            .commit();
        pages = active == 0 ? null : folder(context, active);
    }

    /** The pages started and can read the records. */
    static synchronized void areFine(Context context) {
        if (!prefs(context).getBoolean("proven", true)) {
            prefs(context).edit().putBoolean("proven", true).putInt("before", 0).commit();
        }
    }

    /** Goes back when the pages never said that they are fine. True when there are others now. */
    static synchronized boolean giveUp(Context context) {
        SharedPreferences prefs = prefs(context);
        int active = prefs.getInt("active", 0);
        if (active == 0 || prefs.getBoolean("proven", false)) {
            return false;
        }
        Log.w(TAG, "pages " + active + " did not start");
        int before = usable(context, prefs.getInt("before", 0), apkBuild(context));
        prefs
            .edit()
            .putInt("active", before)
            .putInt("before", 0)
            .putInt("bad", Math.max(active, prefs.getInt("bad", 0)))
            .putBoolean("proven", true)
            .commit();
        pages = before == 0 ? null : folder(context, before);
        return true;
    }

    /** The build of the pages in use. Counts on from the build of the APK. */
    static int build(Context context) {
        return pages == null ? apkBuild(context) : prefs(context).getInt("active", 0);
    }

    /** The build that starts next time, or 0. */
    static int ready(Context context) {
        return prefs(context).getInt("ready", 0);
    }

    static boolean isTimeToLook(Context context) {
        long ago = System.currentTimeMillis() - prefs(context).getLong("looked", 0);
        return ago > BETWEEN_LOOKS || ago < 0;
    }

    /**
     * Where the web view reads a path from. Whatever an update lacks comes from the APK.
     */
    static ProcessedRoute route(String base, String path) {
        // Photos and other files of the phone, which Capacitor opens by itself.
        boolean outside = path.startsWith("/_capacitor_");
        File folder = pages;
        File file = folder == null || outside ? null : new File(folder, path);
        boolean updated = file != null && file.isFile();
        ProcessedRoute route = new ProcessedRoute();
        route.setAsset(!updated && !outside);
        route.setPath(updated ? file.getPath() : base + path);
        return route;
    }

    /** Asks for newer pages and keeps them for the next start. */
    static void look(Context context) throws IOException {
        synchronized (LOOKING) {
            try {
                String address = CapConfig
                    .loadDefault(context)
                    .getPluginConfiguration("Phone")
                    .getString("updates");
                JSONObject note = checked(context, text(new URL(address)));
                int build = note.getInt("build");
                if (note.getString("native").equals(nativeCode(context)) && build > newest(context)) {
                    download(context, new URL(new URL(address), "web-" + build + ".zip"), note, build);
                }
            } catch (FileNotFoundException e) {
                // Nothing published yet.
                Log.i(TAG, "no pages there");
            } catch (GeneralSecurityException | JSONException | RuntimeException e) {
                // Broken, or not made by us. The next look may find a better one.
                Log.w(TAG, "update refused", e);
            }
            prefs(context).edit().putLong("looked", System.currentTimeMillis()).apply();
        }
    }

    private static int newest(Context context) {
        SharedPreferences prefs = prefs(context);
        int here = Math.max(apkBuild(context), prefs.getInt("active", 0));
        return Math.max(here, Math.max(prefs.getInt("ready", 0), prefs.getInt("bad", 0)));
    }

    /** {"note": "...", "signature": "..."}: the note, once the signature under it is right. */
    private static JSONObject checked(Context context, String text)
        throws GeneralSecurityException, JSONException {
        JSONObject file = new JSONObject(text);
        String note = file.getString("note");
        byte[] signature = Base64.decode(file.getString("signature"), Base64.DEFAULT);
        for (Signature mine : signatures(context)) {
            PublicKey key = CertificateFactory
                .getInstance("X.509")
                .generateCertificate(new ByteArrayInputStream(mine.toByteArray()))
                .getPublicKey();
            java.security.Signature check = java.security.Signature.getInstance(
                "EC".equals(key.getAlgorithm()) ? "SHA256withECDSA" : "SHA256withRSA"
            );
            check.initVerify(key);
            check.update(note.getBytes(StandardCharsets.UTF_8));
            if (check.verify(signature)) {
                return new JSONObject(note);
            }
        }
        throw new GeneralSecurityException("signed by someone else");
    }

    private static Iterable<Signature> signatures(Context context) throws GeneralSecurityException {
        try {
            return PackageInfoCompat.getSignatures(context.getPackageManager(), context.getPackageName());
        } catch (PackageManager.NameNotFoundException e) {
            throw new GeneralSecurityException(e);
        }
    }

    private static void download(Context context, URL url, JSONObject note, int build)
        throws IOException, GeneralSecurityException, JSONException {
        File home = home(context);
        if (!home.isDirectory() && !home.mkdirs()) {
            throw new IOException("no room for the update");
        }
        File zip = new File(home, "download.zip");
        File half = new File(home, "half");
        delete(half);
        try {
            MessageDigest hash = MessageDigest.getInstance("SHA-256");
            long total = note.optLong("size");
            // How much is here, and the last hundredth that was told.
            long[] seen = { 0, -1 };
            try (OutputStream out = new FileOutputStream(zip)) {
                fetch(url, MAX_PAGES, (buffer, n) -> {
                    hash.update(buffer, 0, n);
                    out.write(buffer, 0, n);
                    seen[0] += n;
                    long percent = total > 0 ? (seen[0] * 100) / total : 0;
                    if (percent != seen[1]) {
                        seen[1] = percent;
                        progress.at(seen[0], total);
                    }
                });
            }
            if (!hex(hash.digest()).equals(note.getString("sha256"))) {
                throw new GeneralSecurityException("not the file in the note");
            }
            unpack(zip, half);
            File folder = folder(context, build);
            delete(folder);
            if (!new File(half, "index.html").isFile() || !half.renameTo(folder)) {
                throw new IOException("the update has no pages");
            }
            synchronized (WebUpdate.class) {
                SharedPreferences prefs = prefs(context);
                prefs.edit().putInt("ready", build).putString("native", nativeCode(context)).commit();
                clean(home, build, prefs.getInt("active", 0), prefs.getInt("before", 0));
            }
        } finally {
            delete(zip);
            delete(half);
        }
    }

    private static void unpack(File zip, File folder) throws IOException {
        String root = folder.getCanonicalPath() + File.separator;
        long left = MAX_PAGES;
        byte[] buffer = new byte[16 * 1024];
        try (ZipInputStream in = new ZipInputStream(new FileInputStream(zip))) {
            for (ZipEntry entry; (entry = in.getNextEntry()) != null; ) {
                File file = new File(folder, entry.getName());
                if (entry.isDirectory()) {
                    continue;
                }
                if (!file.getCanonicalPath().startsWith(root)) {
                    throw new IOException("a file outside the update");
                }
                File parent = file.getParentFile();
                if (!parent.isDirectory() && !parent.mkdirs()) {
                    throw new IOException("no room for the update");
                }
                try (OutputStream out = new FileOutputStream(file)) {
                    for (int n; (n = in.read(buffer)) > 0; ) {
                        left -= n;
                        if (left < 0) {
                            throw new IOException("the update is too big");
                        }
                        out.write(buffer, 0, n);
                    }
                }
            }
        }
    }

    private interface Sink {
        void write(byte[] buffer, int n) throws IOException;
    }

    private static String text(URL url) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        fetch(url, MAX_NOTE, (buffer, n) -> out.write(buffer, 0, n));
        return new String(out.toByteArray(), StandardCharsets.UTF_8);
    }

    private static void fetch(URL url, long limit, Sink sink) throws IOException {
        HttpURLConnection connection = (HttpURLConnection) url.openConnection();
        connection.setConnectTimeout(15_000);
        connection.setReadTimeout(20_000);
        connection.setUseCaches(false);
        try {
            int code = connection.getResponseCode();
            if (code == 404) {
                throw new FileNotFoundException(url.getPath());
            }
            if (code != 200) {
                throw new IOException("HTTP " + code);
            }
            try (InputStream in = connection.getInputStream()) {
                byte[] buffer = new byte[16 * 1024];
                for (int n; (n = in.read(buffer)) > 0; ) {
                    limit -= n;
                    if (limit < 0) {
                        throw new IOException("the file is too big");
                    }
                    sink.write(buffer, n);
                }
            }
        } finally {
            connection.disconnect();
        }
    }

    /** The build when its pages are here and newer than the APK, otherwise 0. */
    private static int usable(Context context, int build, int apk) {
        return build > apk && new File(folder(context, build), "index.html").isFile() ? build : 0;
    }

    private static void clean(File home, int... keep) {
        File[] all = home.listFiles();
        for (File file : all == null ? new File[0] : all) {
            boolean stays = false;
            for (int build : keep) {
                stays |= file.getName().equals(String.valueOf(build));
            }
            if (!stays) {
                delete(file);
            }
        }
    }

    private static void delete(File file) {
        File[] inside = file.listFiles();
        for (File child : inside == null ? new File[0] : inside) {
            delete(child);
        }
        if (file.exists() && !file.delete()) {
            Log.w(TAG, "still there: " + file.getName());
        }
    }

    /** What scripts/native-code.mjs worked out when the APK was built. */
    private static String nativeCode(Context context) {
        try (InputStream in = context.getAssets().open("public/native-code.txt")) {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buffer = new byte[256];
            for (int n; (n = in.read(buffer)) > 0; ) {
                out.write(buffer, 0, n);
            }
            return new String(out.toByteArray(), StandardCharsets.UTF_8).trim();
        } catch (IOException e) {
            return "unknown";
        }
    }

    private static int apkBuild(Context context) {
        try {
            PackageInfo info = context.getPackageManager().getPackageInfo(context.getPackageName(), 0);
            return (int) PackageInfoCompat.getLongVersionCode(info);
        } catch (PackageManager.NameNotFoundException e) {
            return Integer.MAX_VALUE;
        }
    }

    private static String hex(byte[] bytes) {
        StringBuilder text = new StringBuilder();
        for (byte b : bytes) {
            text.append(String.format(Locale.ROOT, "%02x", b));
        }
        return text.toString();
    }

    private static File home(Context context) {
        return new File(context.getFilesDir(), "pages");
    }

    private static File folder(Context context, int build) {
        return new File(home(context), String.valueOf(build));
    }

    private static SharedPreferences prefs(Context context) {
        return context.getSharedPreferences("web-update", Context.MODE_PRIVATE);
    }
}
