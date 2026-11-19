# Nutrition Journal

A personal food diary for iPhone and Android, built with Expo and React Native. It stores entries in SQLite on each device.

## What you can do

- Four tabs: **Today**, **Diary**, **Progress** and **Settings**, with a center **+** for quick actions (log food, scan, manual entry, copy yesterday).
- Log food from recent foods or favorites in a couple of taps: pick a serving (½, 1, 1½, 2 or any amount) and save to a meal. Each reuse creates its own entry with the values used at that time.
- Browse any date with the week strip or date picker, copy a past day's foods to today, and remove entries with Undo.
- Set optional daily goals for calories, protein, fiber, carbs and fat. Progress shows 7- and 30-day averages using only days where the value is complete.

- Log and edit meals with calories, protein, carbs, fat and fiber. Review totals by date.
- Scan a packaged food barcode or type it in. Open Food Facts supplies the product name, brand, package size and available nutrition per 100 g, scaled to the serving weight you enter. Labels that list only kilojoules are converted to calories, and missing nutrients stay blank. Barcode lookups send the barcode to Open Food Facts. Manual logging works offline.
- See which nutrients are missing from a day's entries, so a partial total isn't mistaken for a complete one.
- Import Cronometer Servings or Daily Nutrition CSV files through the device file picker. The review screen shows new entries, updates, invalid rows and possible overlaps. Your CSV is parsed on the device.
- Reimport overlapping date ranges without duplicating matching servings. Identical servings in the same file retain their occurrence counts. Similar manually logged foods and changed portions are held for review.
- Keep a Cronometer daily total or individual food entries for a date. The importer prevents adding both. A Servings export with no nutrition columns still imports the foods and counts their calories as missing. Daily Nutrition totals are useful on dates where you only want the historical totals.

## Back up and restore

Android phone backups don't include the diary (`allowBackup` is off), so save your own backup file:

- **Save backup** writes every entry (including removal markers), favorites and goals to a JSON file and opens the share sheet. Save it to Files, Drive or another place you trust. It contains your food entries, so treat it as private.
- **Restore backup** merges a backup into the diary on this phone. It adds missing entries and applies removals from the backup. It keeps this phone's version of entries that exist in both, and never deletes entries that are only on this phone. A Cronometer daily total and individual foods are never combined on one date. Restoring the same file twice adds nothing.

## Upgrades and the database

The diary is stored in `nutrition-journal.db`. `src/storage.js` holds numbered migrations and records the applied version in `PRAGMA user_version`. Add a new migration at the end for every schema change; never edit a released one. `test/storage.test.js` opens a database shaped exactly like v0.1.0 and checks that it upgrades without losing entries or removals.

## Run and verify

Requires Node 22.13 or later and npm.

```sh
npm ci
npm test
npm run bundle
npm start
```

The tests exercise CSV parsing, duplicate handling, database upgrades, backup and restore, barcode product handling and number parsing. They use synthetic data only. The bundle command checks Metro compilation for Android and iOS. Camera, file picker and storage should be smoke-tested on a physical phone.

## Download the Pixel APK from GitHub

Once published, download `NutritionJournal.apk` from [Releases](../../releases) while signed into GitHub with access to this private repo. The standalone APK works without Expo or weekly renewal.

To publish the first release:

1. On your Mac, run `bash scripts/setup-android-signing.sh` from a current copy of the repo. If GitHub CLI is already signed in, the script can save the repository secret directly. Otherwise, it copies the signing pack to your clipboard.
2. If prompted, open [Actions repository secrets](../../settings/secrets/actions), choose **New repository secret**, and save it as `ANDROID_SIGNING_PACK`. Clear your clipboard after saving. Keep the private local backup the script identifies.
3. Open [Android APK](../../actions/workflows/android-apk.yml) in GitHub and choose **Run workflow** on `main`. The workflow builds the standalone arm64 APK, signs and verifies it, then attaches it to the GitHub release.

For subsequent releases, increase `expo.version` and `expo.android.versionCode` in `app.json` (v0.1.0 shipped with versionCode 1, v0.2.0 with 2, v0.3.0 with 3), and reuse the same signing secret so the APK updates in place. Before publishing, install the new APK over the previous release on a phone with diary data and confirm the entries are still there.

## Build with Expo

The preview profile creates an installable Android APK and an internal iOS build. EAS requires an Expo account and platform signing credentials. Reuse the same Android signing key for upgrades.

```sh
npx eas-cli login
npx eas-cli build:configure
npx eas-cli build --platform android --profile preview
npx eas-cli build --platform ios --profile preview
```

For an internal iPhone build, use Apple Developer signing and register the iPhone with `npx eas-cli device:create` before building. The APK can be installed directly on the Pixel without weekly sideload renewal.

## Health data and device sync

The first version keeps each phone's journal on that device. Apple Health access requires an iPhone companion with HealthKit permission. A future sync layer can share selected records from that iPhone with the Pixel, and Android Health Connect can provide Android-side data. Nutrition sync should preserve source identifiers and route overlapping records through the same review process as CSV imports.
