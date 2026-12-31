# DriveLog

Phone-first PWA for one job: know what your car costs and what it needs next.
Fuel, maintenance, papers, and budget, stored on the device. English and Arabic (RTL).

**[Open DriveLog](https://abdalahshaban07.github.io/DriveLog/)** · [Releases](https://github.com/abdalahshaban07/DriveLog/releases)

## Run

```bash
npm ci
npm start            # http://localhost:4200
```

The welcome page offers a sample car, so every screen has data to look at.

## Check

```bash
npm test             # unit tests (Vitest)
npm run e2e          # Playwright, one worker on purpose
npm run build        # production build
```

## Release

1. Only when the owner says so, set the version in `package.json`, `APP_VERSION` (`src/app/core/config.ts`) and the start screen in `src/index.html`.
2. Write the notes in `public/whats-new.json`, English and Arabic. The app shows them in What's new and on the welcome page.
3. Push to `fe-mobile-app`. That builds and signs the app and the site once, and tries them in browsers and on emulators.
4. Publish, from a clean checkout of that commit:

   ```bash
   bash scripts/publish.sh "Merge branch 'fe-mobile-app': what is new" --check   # looks, sends nothing
   bash scripts/publish.sh "Merge branch 'fe-mobile-app': what is new"
   ```

   It waits for the tests, then sends the files they tried: the site through `main`, and the app through a tag.
   Installed apps get new pages by themselves. A new APK goes out only when the Android side changed;
   to force one, put `[apk]` in the message of the pushed commit and add `--apk`.

Do not merge to `main` or make a release by hand. The script does both, then checks what people really get.

## Layout

| Folder | Holds |
|--------|-------|
| `src/app/domain` | Pure rules: economy, dues, health, budget, advisor. No Angular |
| `src/app/data` | IndexedDB store, public data, online assistant |
| `src/app/features` | One folder per screen; Home cards in `features/home/cards` |
| `src/app/ui` | Shared controls, charts, design tokens |
| `src/app/layout` | Shell, bottom nav, page titles |
| `src/app/pwa` | Install, reminders, backup, updates |
| `src/app/i18n` | `en.ts` and `ar.ts`, same keys in both |

Rules worth knowing:

- The online AI is off until the user turns it on (`assistantOptIn`), and then runs only when they ask. Page headlines are computed on the device.
- Amber text uses `--fuel-ink`, which stays readable on light paper. `--fuel` is for fills.

Product scope is in [PRODUCT.md](PRODUCT.md), the visual rules in
[design-system/MASTER.md](design-system/MASTER.md).
