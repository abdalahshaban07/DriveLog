package io.github.abdalahshaban07.drivelog;

import android.app.job.JobInfo;
import android.app.job.JobParameters;
import android.app.job.JobScheduler;
import android.app.job.JobService;
import android.content.ComponentName;
import android.content.Context;
import android.util.Log;
import java.io.IOException;

/** The icon of the day and new pages, both looked at by Android at a quiet moment. */
public class ChoresJob extends JobService {

    /** A few times a day. */
    static final int ICON = 4108;
    /** For when the app was left with the wrong icon and MainActivity could not change it. */
    static final int ICON_SOON = 4109;
    static final int UPDATE = 4110;

    private static final String TAG = "ChoresJob";
    private static final long MINUTE = 60 * 1000L;

    /** Every time the app opens. */
    static void plan(Context context) {
        JobScheduler jobs = context.getSystemService(JobScheduler.class);
        // Scheduling again would start the wait over, so a waiting job is left alone.
        if (jobs.getPendingJob(ICON) == null) {
            jobs.schedule(job(context, ICON).setPeriodic(6 * 60 * MINUTE).setPersisted(true).build());
        }
        if (jobs.getPendingJob(UPDATE) == null && WebUpdate.isTimeToLook(context)) {
            jobs.schedule(job(context, UPDATE).setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY).build());
        }
    }

    /** Every time the app leaves the screen. */
    static void afterLeaving(Context context) {
        if (!AppIcon.isRight(context)) {
            context
                .getSystemService(JobScheduler.class)
                .schedule(job(context, ICON_SOON).setMinimumLatency(15 * MINUTE).setPersisted(true).build());
        }
    }

    private static JobInfo.Builder job(Context context, int id) {
        return new JobInfo.Builder(id, new ComponentName(context, ChoresJob.class));
    }

    @Override
    public boolean onStartJob(JobParameters params) {
        if (params.getJobId() != UPDATE) {
            if (!MainActivity.isInUse()) {
                AppIcon.change(this);
            }
            return false;
        }
        Context app = getApplicationContext();
        new Thread(() -> {
            boolean again = false;
            try {
                WebUpdate.look(app);
            } catch (IOException e) {
                // Weak internet, or a download cut short: Android tries again after a while.
                again = true;
                Log.w(TAG, "looking for new pages failed", e);
            }
            jobFinished(params, again);
        }).start();
        return true;
    }

    @Override
    public boolean onStopJob(JobParameters params) {
        return params.getJobId() == UPDATE;
    }
}
