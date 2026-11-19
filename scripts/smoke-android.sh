#!/usr/bin/env bash
# Installs an APK on the running emulator, opens the app, and fails if it crashes or closes within 30 seconds.
set -euo pipefail
apk="$1"
package=com.jeffpoze.nutritionjournal
adb install -r "$apk"
adb logcat -c
adb shell monkey -p "$package" -c android.intent.category.LAUNCHER 1
for _ in $(seq 1 30); do
  sleep 1
  if adb logcat -d -b crash | grep -q "$package"; then
    adb logcat -d -b crash
    echo "::error::The app crashed on launch"
    exit 1
  fi
done
if ! adb shell pidof "$package" > /dev/null; then
  adb logcat -d | tail -200
  echo "::error::The app is not running 30 seconds after launch"
  exit 1
fi
echo "The app opened and is still running after 30 seconds."
