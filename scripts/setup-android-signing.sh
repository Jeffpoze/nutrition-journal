#!/usr/bin/env bash
set -euo pipefail
umask 077

signing_dir="$HOME/.nutrition-journal-signing"
pack="$signing_dir/android-signing-pack"
mkdir -p -m 700 "$signing_dir"

if [[ ! -s "$pack" ]]; then
  temp_dir="$(mktemp -d "$signing_dir/setup.XXXXXXXX")"
  trap 'rm -rf "$temp_dir"' EXIT
  export NUTRITION_SIGNING_PASSWORD="$(openssl rand -hex 24)"
  openssl req -x509 -newkey rsa:3072 -nodes -sha256 -days 10000 \
    -subj '/CN=Nutrition Journal/' -keyout "$temp_dir/key.pem" -out "$temp_dir/cert.pem" 2>/dev/null
  openssl pkcs12 -export -name nutrition-journal -inkey "$temp_dir/key.pem" -in "$temp_dir/cert.pem" \
    -out "$temp_dir/key.p12" -passout env:NUTRITION_SIGNING_PASSWORD
  {
    printf '%s\n' "$NUTRITION_SIGNING_PASSWORD"
    base64 < "$temp_dir/key.p12" | tr -d '\r\n'
    printf '\n'
  } > "$temp_dir/pack"
  # Never replace an existing signing key, even if two setups start together.
  ln "$temp_dir/pack" "$pack"
  unset NUTRITION_SIGNING_PASSWORD
fi

if command -v gh >/dev/null && gh auth status --hostname github.com >/dev/null 2>&1; then
  if gh secret set ANDROID_SIGNING_PACK --repo Jeffpoze/nutrition-journal --app actions < "$pack"; then
    printf 'Signing secret saved. Keep a private backup of %s\n' "$pack"
    exit 0
  fi
fi

if command -v pbcopy >/dev/null; then
  pbcopy < "$pack"
  printf '%s\n' 'Signing secret copied. Paste it as the value of ANDROID_SIGNING_PACK under GitHub Actions repository secrets.'
  printf '%s\n' 'Clear the clipboard after saving. Keep a private backup at the path below.'
fi
printf '%s\n' "$pack"
