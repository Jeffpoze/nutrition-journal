#!/usr/bin/env bash
# Keeps the iPhone app from expiring. Apps signed with a free Apple account stop opening after 7 days,
# so this re-signs and reinstalls when the installed build has under 2 days left. Your data stays:
# installing over the app keeps its database. Run it by hand or daily from launchd (see the .plist next to it).
#   scripts/reinstall-iphone.sh          reinstall only when needed
#   scripts/reinstall-iphone.sh --force  reinstall now
set -euo pipefail
export PATH="/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin"
export LANG=en_US.UTF-8 LC_ALL=en_US.UTF-8
cd "$(dirname "$0")/.."

DEVICE="${IPHONE_UDID:-00008150-00022D122644401C}"
BUNDLE=com.jeffpoze.nutritionjournal
APP=ios/build-device/Build/Products/Release-iphoneos/NutritionJournal.app
log() { echo "$(date '+%Y-%m-%d %H:%M') $*"; }
expiry() { security cms -D -i "$APP/embedded.mobileprovision" 2>/dev/null | plutil -extract ExpirationDate raw -; }
seconds_left() { echo $(( $(date -j -u -f '%Y-%m-%dT%H:%M:%SZ' "$1" +%s) - $(date +%s) )); }
build() {
  xcodebuild -workspace ios/NutritionJournal.xcworkspace -scheme NutritionJournal -configuration Release \
    -destination 'generic/platform=iOS' -derivedDataPath ios/build-device DEVELOPMENT_TEAM="$team" \
    -allowProvisioningUpdates build -quiet
}

if [[ "${1:-}" != --force && -f "$APP/embedded.mobileprovision" ]]; then
  expires=$(expiry)
  if (( $(seconds_left "$expires") > 2 * 86400 )); then
    log "Signature good until $expires; nothing to do."
    exit 0
  fi
fi

if ! xcrun devicectl list devices 2>/dev/null | grep "$DEVICE" | grep -q 'available\|connected'; then
  log "iPhone isn't reachable (same Wi-Fi or a cable is needed). Will try again next run."
  exit 75
fi

team=$(security find-certificate -c "Apple Development" -p | openssl x509 -noout -subject | sed -n 's/.*OU *= *\([A-Z0-9]*\).*/\1/p')
log "Re-signing with team $team from $(git rev-parse --abbrev-ref HEAD) @ $(git rev-parse --short HEAD)"
build
# Xcode reuses a cached free profile until it expires. If the new build still runs out soon, remove the cached
# profile for this app so Xcode makes a fresh 7-day one.
if (( $(seconds_left "$(expiry)") < 2 * 86400 )); then
  profiles="$HOME/Library/Developer/Xcode/UserData/Provisioning Profiles"
  for file in "$profiles"/*.mobileprovision "$HOME/Library/MobileDevice/Provisioning Profiles"/*.mobileprovision; do
    [[ -f "$file" ]] || continue
    if security cms -D -i "$file" 2>/dev/null | plutil -extract Entitlements.application-identifier raw - 2>/dev/null | grep -q "\.$BUNDLE\$"; then
      log "Removing expiring cached profile $(basename "$file")"
      rm -f -- "$file"
    fi
  done
  build
fi
xcrun devicectl device install app --device "$DEVICE" "$APP" > /dev/null
log "Installed. New signature good until $(expiry)."
