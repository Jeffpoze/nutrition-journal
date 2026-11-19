# Nutrition Journal

A personal food diary for iPhone and Android, built with Expo and React Native. It stores entries in SQLite on each device.

## What you can do

- Log and edit meals with calories, protein, carbs, fat and fiber. Review totals by date.
- Scan a packaged food barcode or type it in. Open Food Facts supplies available nutrition data, scaled to the serving weight you enter. Barcode lookups send the barcode to Open Food Facts. Manual logging works offline.
- Import Cronometer Servings or Daily Nutrition CSV files through the device file picker. The review screen shows new entries, updates, invalid rows and possible overlaps. Your CSV is parsed on the device.
- Reimport overlapping date ranges without duplicating matching servings. Identical servings in the same file retain their occurrence counts. Similar manually logged foods and changed portions are held for review.
- Keep a Cronometer daily total or individual food entries for a date. The importer prevents adding both. A Servings export with no nutrition columns still imports the foods and counts their calories as missing. Daily Nutrition totals are useful on dates where you only want the historical totals.

## Run and verify

Requires Node 22.13 or later and npm.

```sh
npm ci
npm test
npm run bundle
npm start
```

The tests exercise CSV parsing and duplicate handling. The bundle command checks Metro compilation for Android and iOS. Camera, file picker and storage should be smoke-tested on a physical phone.

## Download the Pixel APK from GitHub

Once published, download `NutritionJournal.apk` from [Releases](../../releases) while signed into GitHub with access to this private repo. The standalone APK works without Expo or weekly renewal.

To publish the first release:

1. On your Mac, run `bash scripts/setup-android-signing.sh` from a current copy of the repo. If GitHub CLI is already signed in, the script can save the repository secret directly. Otherwise, it copies the signing pack to your clipboard.
2. If prompted, open [Actions repository secrets](../../settings/secrets/actions), choose **New repository secret**, and save it as `ANDROID_SIGNING_PACK`. Clear your clipboard after saving. Keep the private local backup the script identifies.
3. Open [Android APK](../../actions/workflows/android-apk.yml) in GitHub and choose **Run workflow** on `main`. The workflow builds the standalone arm64 APK, signs and verifies it, then attaches it to the GitHub release.

For subsequent releases, increase both `expo.version` and `expo.android.versionCode` in `app.json`, and reuse the same signing secret so the APK updates in place.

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
