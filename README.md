# NutriJournal

A personal food and health journal for iPhone and Android, built with Expo and React Native. Everything is stored in SQLite on each phone; the two phones stay in step through an end-to-end encrypted sync. (The project, package ID and database keep the name Nutrition Journal so upgrades stay in place.)

## What you can do

- **Today:** calorie, protein, fiber and water rings; carbs and fat bars; **Next up** (protein still to go with your best protein-per-calorie foods, a dose that's due, today's workout); quick water for drinks your bottle doesn't track; a note for the day; weight, sleep and steps.
- **Log food:** recent foods, favorites, saved meals, global search (Health Canada CNF and USDA SR Legacy offline, Open Food Facts products sold in Canada), barcode scanning with a full-screen scanner, and manual entry. Every entry keeps the values used at that time.
- **Food scale:** add your Arboleaf food scale once in Settings, then tap the scale beside a food (or **Weigh on scale** on its serving). Grams show live; the weight is used once it's steady. The scale's own ml / milk ml / fl oz / lb oz reading is shown alongside; logging always uses grams.
- **Diary:** any date, a week strip, meal actions (save as a meal, copy to today or tomorrow, move, remove), the day's eating window, a note, and filling in missing macros from similar foods after you review them.
- **Progress:** 7, 30 or 90 days, everything, or any two dates. Week summary; weight with a 7-day trend and every weigh-in; body composition (body fat, fat mass, lean mass); body scans from your scale app's full report (the Arboleaf PDF, or screenshots of its In-depth Report), with muscle and fat by body part laid out like the Arboleaf report; medication; training.
- **Training:** an editable routine (the Lazy Bowflex Workout by default), a checklist with sets and a rest timer, per-exercise history, and walks.
- **Doses:** a dose log and an optional weekly schedule with a one-tap "Taken now". It records what you take; it never suggests doses or timing.
- **Reminders:** local notifications for workout days and the weekly dose, chosen per phone.
- **Meta glasses HUD:** on Meta Ray-Ban Display glasses, a card with today's calories, protein, water, carbs and fat against your goals. It redraws as you log; pinch **+250 mL** with the Neural Band to log water, or **Refresh**.
- **Cronometer:** a one-time move from Servings or Daily Nutrition CSV, with a review of overlaps. Importing again never duplicates entries.

## Import Arboleaf body scans

In **Progress → Body → Import**, select a PDF from Files or up to six screenshots of one In-depth Report. Review the extracted values and scan date before saving. Recognition runs on the phone. The saved measurements sync with the rest of the journal when phones are paired.

Android builds accept these files via **Share → NutriJournal**. On iPhone, save the report to Files and open it from **Progress → Body → Import**.

## Apple Health and sync

The iPhone reads Apple Health (read-only): weight, body fat and lean mass from your scale, water, sleep, steps, heart data and Health app medications. Apple Health has no types for skeletal muscle, body water or visceral fat; those come from body scans.

Sync runs through a Cloudflare Worker and D1 (`sync-worker/`) that only ever stores encrypted items. Pair the phones once with a QR code (Settings → Connections → Sync between phones); the key stays in the iOS Keychain / Android Keystore. It syncs on open, after changes, every minute while open, and in the background when the system allows. The newest change wins, deletions included.

## Meta Ray-Ban Display glasses

The HUD lives in `modules/glasses-hud`, a local Expo module around Meta's Wearables Device Access Toolkit 1.1.0 (iOS `MWDATCore` + `MWDATDisplay`, fetched by the podspec on `pod install`; Android `com.meta.wearable:mwdat-*` from Maven Central). The phone draws the whole card over Bluetooth on every change; the glasses keep nothing. `src/glassesHud.js` builds the card.

1. In Meta AI, pair the glasses and turn on Developer Mode: **Settings → App Info**, tap **App Version** five times. Developer Mode needs no Wearables Developer Center app ID.
2. In NutriJournal, **Settings → Connections → Meta glasses HUD → Set up glasses**, then **Connect in Meta AI** and approve.
3. **Show on glasses** (also in the + menu). Swipe back on the glasses or tap **Stop showing** to close it.

The toolkit needs iOS 17.2 and Android 10 or later, and Meta's iOS frameworks need a current Xcode (26.4 or later; they were built with Swift 6.4). Meta's analytics are turned off in the app's Info.plist.

## Back up and restore

Settings → Data & Backup → **Save backup** writes everything (entries and removal markers, favorites, goals, workouts, doses, meals, water, notes, body scans and Apple Health samples) to a JSON file. **Restore backup** merges a file into this phone: it adds what's missing and never deletes anything only on this phone. Treat backups as private.

## Upgrades and the database

`src/storage.js` holds numbered migrations and records the applied one in `PRAGMA user_version`. Add a migration at the end for every schema change; never edit a released one. Tests open a database shaped like v0.1.0 and check it upgrades without losing anything.

## Run and verify

Requires Node 22.13 or later.

```sh
npm ci
npm run lint
npm test
npm start
```

Tests use synthetic data and real scale frames only. CI also builds the Release app for an Android emulator and checks it opens and stays running.

## Releases (Pixel)

A run of [Android APK](../../actions/workflows/android-apk.yml) on `main` builds and signs a fresh `NutriJournal.apk` and replaces the single "NutriJournal" release in [Releases](../../releases) with it. There are no version tags; the build number (the commit count) stays internal, so each update installs in place over the app. The workflow runs on a push to `main` only when the workflow file itself changes; otherwise run it by hand. Signing uses the `ANDROID_SIGNING_PACK` repository secret from `scripts/setup-android-signing.sh`; reuse the same key for every release. A manual run on another branch builds a signed test APK without publishing.

## iPhone builds

```sh
npx expo prebuild --platform ios
scripts/reinstall-iphone.sh --force
```

Builds signed with a free Apple account stop opening after 7 days. `scripts/reinstall-iphone.sh` re-signs and reinstalls when the installed build has under 2 days left; `scripts/com.jeffpoze.nutritionjournal.reinstall.plist` runs it daily from launchd. The iPhone needs to be on the same Wi-Fi (or a cable) and the Mac awake.
