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
`.github/workflows/android.yml`: the unit tests, the browser tests, the build, and `native/e2e` on
emulators side by side (`scripts/emulator-part.sh` says what each one runs; a new spec file goes in
there too, and the run fails until it does). It takes about three minutes, because nothing slow is
done twice:

- **The phone** (`scripts/phone.sh`). Android is started once and saved while it is on. Every part
  wakes that same phone in five seconds. A change of the script makes new ones, and so do 90 days
  and a machine with a new processor: such a run takes about two minutes longer.
- **The Android side of the APK.** Gradle builds it when it changes. Other changes put their pages in
  the one that is there (`scripts/pages-into-apk.mjs`).
- **The signed APK**, installed over the published one, is made only when the Android side is not the
  published one, or for a commit with `[apk]` in its message.

GitHub runs twenty jobs at once and the run has twenty, so another one makes all of them wait. A part
that fails runs once more on a fresh phone; when that passes, the run carries a warning with the name
of the test, to be mended. Pictures of every page are in the run's `emulator-shots-screens-1` to `-3`.

## Publish

```
bash scripts/publish.sh "Merge branch 'fe-mobile-app': what is new"
```

Everything is built, signed and tried when a commit reaches `fe-mobile-app`. The command waits for
those tests when they are still running, and sends nothing unless all of them pass. Publishing builds
nothing: the phones and the website get the same files that were tried (`scripts/publish-app.sh`,
`pages.yml`). It merges into `main`, which publishes the website, puts a tag on the commit, and then
asks from outside until the website and the app's update are really there. The tag:

- `app-web-` + the date and a counter, for most changes. The installed app downloads the new pages
  from the `app-live` release when it opens. A strip on top of the page shows the download and has
  a button that opens the new version at once. Without a tap on it, the new version starts the
  next time the app opens, or when someone comes back to it after a minute away and was not typing.
- `app-v` + the version and a counter, when the change touches what only an APK can bring
  (`android/`, a plugin; `scripts/native-code.mjs` compares it with the newest published APK), or
  with `--apk` for a commit with `[apk]` in its message. It adds the APK to the releases page as a
  pre-release, and publishes the pages too. The app looks at the releases page once a day and offers a newer build.

The version stays as it is until the owner asks for another (`README.md` says where it is written).
The build number is the number of the workflow run that made the files, so it always grows.

An update is trusted because of the signature of the installed APK. If Google Play ever signs
the app, give Google this same key, or the app stops accepting updates.

The signing key is in the repository's secrets (`ANDROID_KEYSTORE_BASE64`,
`ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`), and the owner has a copy. An update
signed with any other key does not install.
