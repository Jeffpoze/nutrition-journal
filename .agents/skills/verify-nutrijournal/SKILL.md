---
name: verify-nutrijournal
description: Verify changes to NutriJournal before handoff. Use for diary, pantry, storage, backup, sync, native integrations, and changes that need a rendered device or simulator check.
---

# Verify NutriJournal

Run commands from the repository root. Use Node 24 to match CI. Run `npm ci` when dependencies need installing. For pull-request verification, run `npm run lint` and `npm test`. For local iteration, use the closest test files first.

| Changed behavior | Focused command |
| --- | --- |
| Diary imports, serving edits, and pantry deductions | `node --test test/diary.test.js test/pantryDiary.test.js test/storage.test.js` |
| Persistence and backup | `node --test test/storage.test.js test/backup.test.js` |
| Offline sync, conflicts, and recovery | `node --test test/sync.test.mjs` |
| Barcode lookup and package labels | `node --test test/barcode.test.js test/packageLabels.test.js` |
| Recipes and shopping | `node --test test/recipes.test.js test/shopping.test.js` |
| Health and connected devices | Use the relevant files in `test/` and verify platform-specific behavior on a suitable test device. |

For UI changes, also follow the Studio UI/UX gate in `AGENTS.md`. Exercise the changed journey on a simulator, emulator, or dedicated test device with synthetic data. Use a build made from the commit under review. For the diary-to-pantry example, follow `BUILD.md` and check both the diary entry and the stock count before and after relaunch.

For an Android Release launch check, run `bash scripts/smoke-android.sh /absolute/path/to/test.apk` with exactly one test emulator connected. The script installs the APK, clears logcat, and checks that the app remains open. Use an emulator dedicated to the test. Verify feature behavior in the app itself.

Record the commit, target environment, fixture, commands, observed results, and evidence. Use `pending` for any check that needs a device or setup you lack. Use synthetic journal entries and test accounts in logs, captures, and shared fixtures.
