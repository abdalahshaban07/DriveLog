package io.github.abdalahshaban07.drivelog;

import android.content.Context;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import android.database.sqlite.SQLiteOpenHelper;
import android.database.sqlite.SQLiteStatement;
import android.util.Log;
import java.io.File;
import java.util.ArrayList;
import java.util.List;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** The user's records: one row per record, stored as the JSON the app works with. */
class RecordsDb extends SQLiteOpenHelper {

    static final String NAME = "drivelog.db";
    /** Raise it together with a step in onUpgrade. */
    private static final int VERSION = 1;

    private final Context context;

    RecordsDb(Context context) {
        // Android's own answer to a damaged file is to delete it and carry on empty.
        // Leave it where it is: opening then fails, and the app offers a restore.
        super(context, NAME, null, VERSION, (db) -> Log.e("RecordsDb", "damaged database"));
        this.context = context;
    }

    /** Moves records that cannot be opened out of the way, without deleting them. */
    void setAside() {
        close();
        String kept = ".unreadable-" + System.currentTimeMillis();
        for (String suffix : new String[] { "", "-journal" }) {
            File file = context.getDatabasePath(NAME + suffix);
            if (file.exists() && !file.renameTo(new File(file.getPath() + kept))) {
                throw new IllegalStateException("could not move " + file.getName());
            }
        }
    }

    @Override
    public void onConfigure(SQLiteDatabase db) {
        // One small file, one writer. A finished save must survive a pulled battery.
        db.disableWriteAheadLogging();
        db.execSQL("PRAGMA synchronous = FULL");
    }

    @Override
    public void onCreate(SQLiteDatabase db) {
        db.execSQL(
            "CREATE TABLE records (" +
                "store TEXT NOT NULL, " +
                "id TEXT NOT NULL, " +
                "json TEXT NOT NULL, " +
                "updated_at TEXT NOT NULL, " +
                "PRIMARY KEY (store, id)) WITHOUT ROWID"
        );
    }

    @Override
    public void onUpgrade(SQLiteDatabase db, int from, int to) {
        // Runs inside one transaction: a failed step leaves the old version untouched.
        throw new IllegalStateException("no upgrade from " + from + " to " + to);
    }

    List<String> getAll(String store) {
        List<String> rows = new ArrayList<>();
        try (
            Cursor cursor = getReadableDatabase().rawQuery(
                "SELECT json FROM records WHERE store = ? ORDER BY id",
                new String[] { store }
            )
        ) {
            while (cursor.moveToNext()) {
                rows.add(cursor.getString(0));
            }
        }
        return rows;
    }

    /** Every change is applied, or none is. */
    void write(JSONArray ops) throws JSONException {
        SQLiteDatabase db = getWritableDatabase();
        db.beginTransaction();
        try (
            SQLiteStatement put = db.compileStatement(
                "INSERT OR REPLACE INTO records (store, id, json, updated_at) VALUES (?, ?, ?, ?)"
            );
            SQLiteStatement delete = db.compileStatement("DELETE FROM records WHERE store = ? AND id = ?");
            SQLiteStatement clear = db.compileStatement("DELETE FROM records WHERE store = ?")
        ) {
            for (int i = 0; i < ops.length(); i++) {
                JSONObject op = ops.getJSONObject(i);
                String kind = op.getString("kind");
                String store = op.getString("store");
                switch (kind) {
                    case "put":
                        put.bindString(1, store);
                        put.bindString(2, op.getString("id"));
                        put.bindString(3, op.getString("json"));
                        put.bindString(4, op.getString("at"));
                        put.executeInsert();
                        break;
                    case "delete":
                        delete.bindString(1, store);
                        delete.bindString(2, op.getString("id"));
                        delete.executeUpdateDelete();
                        break;
                    case "clear":
                        clear.bindString(1, store);
                        clear.executeUpdateDelete();
                        break;
                    default:
                        throw new JSONException("unknown change: " + kind);
                }
            }
            db.setTransactionSuccessful();
        } finally {
            db.endTransaction();
        }
    }
}
