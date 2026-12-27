package io.github.abdalahshaban07.drivelog;

import android.app.PendingIntent;
import android.app.job.JobInfo;
import android.app.job.JobParameters;
import android.app.job.JobScheduler;
import android.app.job.JobService;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.util.Log;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.text.NumberFormat;
import java.util.Currency;
import java.util.Iterator;
import java.util.Locale;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Once a day, with the app closed: has the official fuel price changed? The app
 * hands over the prices it last showed and the words to use (see configure).
 */
public class PriceJob extends JobService {

    static final int ID = 4107;
    private static final String TAG = "PriceJob";
    private static final long DAY = 24 * 60 * 60 * 1000L;
    private static final int MAX_BYTES = 64 * 1024;

    private volatile Thread worker;

    static void configure(Context context, JSONObject config) {
        SharedPreferences.Editor edit = prefs(context).edit().putString("config", config.toString());
        // Once the app has shown the same prices there is nothing left to remember.
        if (told(context).equals(String.valueOf(config.optJSONObject("prices")))) {
            edit.remove("told");
        }
        edit.apply();
        JobScheduler jobs = context.getSystemService(JobScheduler.class);
        if (!config.optBoolean("enabled")) {
            jobs.cancel(ID);
        } else if (jobs.getPendingJob(ID) == null) {
            // Scheduling again would start the day over, so a waiting job is left alone.
            jobs.schedule(
                new JobInfo.Builder(ID, new ComponentName(context, PriceJob.class))
                    .setPeriodic(DAY)
                    .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
                    .setPersisted(true)
                    .build()
            );
        }
    }

    /** The prices the user was last told about from here, as JSON. */
    static String told(Context context) {
        return prefs(context).getString("told", "{}");
    }

    private static SharedPreferences prefs(Context context) {
        return context.getSharedPreferences("price-watch", Context.MODE_PRIVATE);
    }

    @Override
    public boolean onStartJob(JobParameters params) {
        worker = new Thread(() -> {
            boolean again = false;
            try {
                check();
            } catch (IOException e) {
                // Weak internet: Android tries again soon, each time after a longer wait.
                again = true;
                Log.w(TAG, "price check failed", e);
            } catch (JSONException | RuntimeException e) {
                // A broken file: tomorrow's run looks again.
                Log.w(TAG, "price file is broken", e);
            }
            jobFinished(params, again);
        });
        worker.start();
        return true;
    }

    @Override
    public boolean onStopJob(JobParameters params) {
        Thread running = worker;
        if (running != null) {
            running.interrupt();
        }
        return true;
    }

    private void check() throws IOException, JSONException {
        JSONObject config = new JSONObject(prefs(this).getString("config", "{}"));
        if (!config.optBoolean("enabled")) {
            return;
        }
        JSONObject board = fetch(config.getJSONArray("urls"), config.getString("country"));
        JSONObject shown = config.getJSONObject("prices");
        JSONObject told = new JSONObject(told(this));
        JSONObject grades = config.getJSONObject("grades");
        JSONObject current = new JSONObject();
        StringBuilder body = new StringBuilder();
        for (Iterator<String> it = grades.keys(); it.hasNext(); ) {
            String grade = it.next();
            double now = board.optDouble(grade, 0);
            if (!(now > 0)) {
                continue;
            }
            current.put(grade, now);
            double before = told.optDouble(grade, shown.optDouble(grade, 0));
            if (before > 0 && Math.abs(now - before) > 0.001) {
                if (body.length() > 0) {
                    body.append('\n');
                }
                body.append(
                    config
                        .getString("line")
                        .replace("{grade}", grades.getString(grade))
                        .replace("{to}", money(config, now))
                        .replace("{from}", money(config, before))
                );
            }
        }
        if (body.length() > 0 && show(config.getString("title"), body.toString())) {
            prefs(this).edit().putString("told", current.toString()).apply();
        }
    }

    private static JSONObject fetch(JSONArray urls, String country) throws IOException, JSONException {
        IOException last = new IOException("no address to ask");
        for (int i = 0; i < urls.length(); i++) {
            try {
                JSONObject board = new JSONObject(download(urls.getString(i)));
                if (country.equals(board.optString("countryCode"))) {
                    return board;
                }
                last = new IOException("prices for another country");
            } catch (IOException e) {
                last = e;
            }
        }
        throw last;
    }

    private static String download(String address) throws IOException {
        HttpURLConnection connection = (HttpURLConnection) new URL(address).openConnection();
        connection.setConnectTimeout(15_000);
        connection.setReadTimeout(15_000);
        try {
            if (connection.getResponseCode() != 200) {
                throw new IOException("HTTP " + connection.getResponseCode());
            }
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            try (InputStream in = connection.getInputStream()) {
                byte[] buffer = new byte[4096];
                for (int n; (n = in.read(buffer)) > 0; ) {
                    out.write(buffer, 0, n);
                    if (out.size() > MAX_BYTES) {
                        throw new IOException("the price file is too big");
                    }
                }
            }
            return new String(out.toByteArray(), StandardCharsets.UTF_8);
        } finally {
            connection.disconnect();
        }
    }

    private static String money(JSONObject config, double value) throws JSONException {
        NumberFormat format = NumberFormat.getCurrencyInstance(
            Locale.forLanguageTag(config.getString("locale"))
        );
        format.setCurrency(Currency.getInstance(config.getString("currency")));
        format.setMinimumFractionDigits(2);
        format.setMaximumFractionDigits(2);
        return format.format(value);
    }

    private boolean show(String title, String body) {
        NotificationManagerCompat manager = NotificationManagerCompat.from(this);
        if (!manager.areNotificationsEnabled()) {
            return false;
        }
        Intent open = new Intent(this, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        PendingIntent tap = PendingIntent.getActivity(
            this,
            ID,
            open,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
        try {
            manager.notify(
                ID,
                // The app creates this channel each time it starts.
                new NotificationCompat.Builder(this, "prices")
                    .setSmallIcon(R.drawable.ic_stat_drivelog)
                    .setContentTitle(title)
                    .setContentText(body)
                    .setStyle(new NotificationCompat.BigTextStyle().bigText(body))
                    .setContentIntent(tap)
                    .setAutoCancel(true)
                    .build()
            );
            return true;
        } catch (SecurityException e) {
            return false;
        }
    }
}
