# DriveLog for Android

The same Angular app in a Capacitor shell. The website keeps publishing from `main`;
the phone app lives on `fe-mobile-app` and publishes from there.

| What | Where |
|------|-------|
| "Am I in the phone app?" | `src/app/core/platform.ts` |
| Records (SQLite) | `src/app/data/sqlite-store.ts`, `RecordsDb.java`, `RecordsPlugin.java` |
| Reminders | `src/app/pwa/local-reminders.ts`, `src/app/domain/reminder-plan.ts` |
| Daily fuel price check with the app closed | `PriceJob.java` |
| Back, shortcuts, shared photos, bars | `src/app/pwa/native-shell.ts`, `PhonePlugin.java` |
| Voice | `src/app/features/voice/native-voice.ts`, `VoicePlugin.java` |
| Receipt models inside the app | `scripts/ocr-models.mjs` (downloaded at build, checked by hash) |
| Text that differs from the website | the same message key with `.app` at the end, in `ar.ts` and `en.ts` |

## Build and test

There is no need for Android Studio. Every push to `fe-mobile-app` runs
`.github/workflows/android.yml`: unit tests, an APK, and `native/e2e` on an emulator.
Screenshots of every page are in the run's `emulator-shots-screens`.

## Publish

1. Raise `APP_VERSION` in `src/app/core/config.ts` when the version changes.
2. Put a tag on the commit: `app-v` + that version, with a counter after it (`app-v0.9.1`, `app-v0.9.2`).
3. Push the tag. The workflow repeats all tests, signs the APK, opens it on an emulator
   on top of the previous one, and adds it to the releases page as a pre-release.

The build number inside the APK is the number of the workflow run, so it always grows.
The app looks at the releases page once a day and offers a newer build.

The signing key is in the repository's secrets (`ANDROID_KEYSTORE_BASE64`,
`ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`), and the owner has a copy. An update
signed with any other key does not install.
