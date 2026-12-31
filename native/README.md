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
| App icon on occasions | `Seasons.java` (dates), `AppIcon.java`, `scripts/season-icons.mjs` (drawings) |
| Updates without an APK | `WebUpdate.java`, `scripts/web-update.mjs`, `scripts/native-code.mjs` |
| Voice | `src/app/features/voice/native-voice.ts`, `VoicePlugin.java` |
| Receipt reader, 15 MB that download once | `src/app/core/reader-files.ts`, `scripts/ocr-files.mjs` (packs them for the website, checked by hash) |
| Text that differs from the website | the same message key with `.app` at the end, in `ar.ts` and `en.ts` |

## Build and test

There is no need for Android Studio. Every push to `fe-mobile-app` runs
`.github/workflows/android.yml`: unit tests, an APK, and `native/e2e` on eight emulators side by
side (`scripts/emulator-part.sh` says what each one runs; a new spec file goes in there too).
Screenshots of every page are in the run's `emulator-shots-screens-ar` and `-en`.

## Publish

1. The version stays as it is until the owner asks for another (`README.md` says where it is written).
2. Put a tag on the commit: `app-v` + the version, then a counter (`app-v0.1beta`, `app-v0.1beta.2`).
3. Push the tag. The workflow runs all tests, unless this very commit has already passed them on
   the branch. Meanwhile it signs the APK and opens it on an emulator on top of the previous one.
   When both are fine it adds the APK to the releases page as a pre-release.

The build number inside the APK is the number of the workflow run, so it always grows.
The app looks at the releases page once a day and offers a newer build.

### Without a new APK

Most changes are in the pages, and the installed app can bring those by itself:

1. Put a tag `app-web-` + the date and a counter on the commit (`app-web-2027.01.05-1`) and push it.
2. The workflow runs the tests in the same way, signs the pages with the APK's key, and puts them in the
   `app-live` release. Phones look there when the app opens. A strip on top of the page shows the
   download and has a button that opens the new version at once. Without a tap on it, the new version
   starts the next time the app opens, or when someone comes back to it after a minute away and was
   not typing.

It stops when the change touches what only an APK can bring (`android/`, a plugin):
`scripts/native-code.mjs` compares that part with the newest published APK. Then use a
tag `app-v…` as above, which also publishes the pages.

An update is trusted because of the signature of the installed APK. If Google Play ever signs
the app, give Google this same key, or the app stops accepting updates.

The signing key is in the repository's secrets (`ANDROID_KEYSTORE_BASE64`,
`ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`), and the owner has a copy. An update
signed with any other key does not install.
