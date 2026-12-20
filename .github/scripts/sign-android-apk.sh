#!/usr/bin/env bash
# Sign an Android APK and prove what it was signed with.
#
#   usage: sign-android-apk.sh <input.apk> <output.apk>
#
# Environment:
#   ANDROID_SIGNING_MODE       release (default) | test-key
#   ANDROID_KEYSTORE_BASE64    base64 of the release keystore (.jks or .p12)   [release mode]
#   ANDROID_KEYSTORE_PASSWORD  keystore password                                [release mode]
#   ANDROID_KEY_ALIAS          key alias (optional when the keystore holds one key)
#   ANDROID_KEY_PASSWORD       key password (optional; defaults to the keystore password)
#   ANDROID_CERT_SHA256        optional: the SHA-256 digest the release certificate must have.
#                              When set, signing with any other key fails. This is what keeps
#                              updates installable: Android refuses an update signed by a
#                              different key.
#   SIGNING_STATUS_FILE        optional: file to receive a one-line description of the result
#
# release mode never falls back. With no keystore, or a wrong one, the script
# fails; it does not hand back an unsigned or differently signed file.
#
# test-key mode is for validation builds and for a release the person running
# it has explicitly agreed to ship without the release key. It signs with a key
# generated on the spot and thrown away, so the result installs but can never
# update, or be updated by, anything else. The caller is responsible for giving
# the output a name that says so.
set -euo pipefail

usage="usage: sign-android-apk.sh <input.apk> <output.apk>"
in="${1:?$usage}"
out="${2:?$usage}"
mode="${ANDROID_SIGNING_MODE:-release}"

fail() { echo "::error::$*" >&2; exit 1; }

[ -f "$in" ] || fail "APK to sign not found: $in"
case "$mode" in
  release|test-key) ;;
  *) fail "ANDROID_SIGNING_MODE must be 'release' or 'test-key', not '$mode'." ;;
esac

if [ "$mode" = "release" ]; then
  [ -n "${ANDROID_KEYSTORE_BASE64:-}" ] || fail "The Android release keystore (secret ANDROID_KEYSTORE_BASE64) is not available, so $(basename "$out") cannot be signed for release. Nothing was produced. See SIGNING.md."
  [ -n "${ANDROID_KEYSTORE_PASSWORD:-}" ] || fail "ANDROID_KEYSTORE_BASE64 is set but ANDROID_KEYSTORE_PASSWORD is not."
fi

# apksigner and zipalign live in the SDK build-tools directory, which is not on PATH.
find_tool() {
  local name="$1" sdk dir
  if command -v "$name" >/dev/null 2>&1; then
    command -v "$name"
    return 0
  fi
  for sdk in "${ANDROID_HOME:-}" "${ANDROID_SDK_ROOT:-}"; do
    if [ -z "$sdk" ] || [ ! -d "$sdk/build-tools" ]; then
      continue
    fi
    # shellcheck disable=SC2012  # version directories only; sort -V picks the newest
    dir="$(ls -d "$sdk"/build-tools/*/ 2>/dev/null | sort -V | tail -n 1)"
    if [ -n "$dir" ] && [ -x "${dir}${name}" ]; then
      echo "${dir}${name}"
      return 0
    fi
  done
  echo "::error::$name not found on PATH or under ANDROID_HOME/build-tools." >&2
  return 1
}
apksigner="$(find_tool apksigner)"
zipalign="$(find_tool zipalign)"

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
mkdir -p "$(dirname "$out")"

if [ "$mode" = "release" ]; then
  printf '%s' "$ANDROID_KEYSTORE_BASE64" | tr -d '[:space:]' | base64 --decode > "$work/signing.keystore" \
    || fail "ANDROID_KEYSTORE_BASE64 is not valid base64."
  export ANDROID_KEYSTORE_PASSWORD
  export ANDROID_KEY_PASSWORD="${ANDROID_KEY_PASSWORD:-$ANDROID_KEYSTORE_PASSWORD}"
  key_alias="${ANDROID_KEY_ALIAS:-}"
else
  # A fresh key for this one file. Its password is not a secret: the key is deleted when the script ends.
  export ANDROID_KEYSTORE_PASSWORD="throwaway-test-key"
  export ANDROID_KEY_PASSWORD="$ANDROID_KEYSTORE_PASSWORD"
  key_alias="throwaway"
  keytool -genkeypair -keystore "$work/signing.keystore" -storetype PKCS12 \
    -storepass "$ANDROID_KEYSTORE_PASSWORD" -keypass "$ANDROID_KEY_PASSWORD" \
    -alias "$key_alias" -keyalg RSA -keysize 2048 -validity 30 \
    -dname "CN=Schola throwaway test key (not for release), O=Not for release" >/dev/null 2>&1 \
    || fail "Could not create a throwaway test key (keytool failed)."
fi

# Alignment has to happen before signing. Gradle output is already aligned, and
# re-aligning it could undo 16 KB native-library alignment, so only align when needed.
if "$zipalign" -c 4 "$in" >/dev/null 2>&1; then
  cp "$in" "$work/aligned.apk"
else
  "$zipalign" -f -p 4 "$in" "$work/aligned.apk"
fi

sign_args=(sign --ks "$work/signing.keystore"
           --ks-pass env:ANDROID_KEYSTORE_PASSWORD
           --key-pass env:ANDROID_KEY_PASSWORD)
if [ -n "$key_alias" ]; then
  sign_args+=(--ks-key-alias "$key_alias")
fi
"$apksigner" "${sign_args[@]}" --out "$work/signed.apk" "$work/aligned.apk"

# Read the certificate back from the signed file rather than trusting the inputs.
certs="$("$apksigner" verify --print-certs "$work/signed.apk")"
digest="$(printf '%s\n' "$certs" | sed -n 's/^Signer #1 certificate SHA-256 digest: //p' | head -n 1)"
[ -n "$digest" ] || fail "The signed APK did not verify: no signer certificate was reported."

if [ "$mode" = "release" ] && [ -n "${ANDROID_CERT_SHA256:-}" ]; then
  want="$(printf '%s' "$ANDROID_CERT_SHA256" | tr -d ': [:space:]' | tr '[:upper:]' '[:lower:]')"
  have="$(printf '%s' "$digest" | tr -d ': [:space:]' | tr '[:upper:]' '[:lower:]')"
  if [ "$want" != "$have" ]; then
    fail "The keystore in ANDROID_KEYSTORE_BASE64 is not the pinned release key (certificate $have, expected $want). An APK signed with it could not update existing installs, so nothing was produced. Restore the original keystore, or change the ANDROID_CERT_SHA256 variable only if you truly intend to change the signing identity."
  fi
fi

mv -f "$work/signed.apk" "$out"

if [ "$mode" = "release" ]; then
  pinned="not pinned (set the repository variable ANDROID_CERT_SHA256 to this digest to pin it)"
  [ -n "${ANDROID_CERT_SHA256:-}" ] && pinned="matches the pinned digest"
  status="Signed with the release key. Certificate SHA-256 \`$digest\` – $pinned."
else
  status="NOT release-signed: signed with a throwaway test key (certificate SHA-256 \`$digest\`). Cannot update an earlier install or be updated later."
fi

echo "$(basename "$out"): $status"
if [ -n "${SIGNING_STATUS_FILE:-}" ]; then
  mkdir -p "$(dirname "$SIGNING_STATUS_FILE")"
  printf '%s\n' "$status" > "$SIGNING_STATUS_FILE"
fi
if [ -n "${GITHUB_STEP_SUMMARY:-}" ]; then
  echo "**Android** \`$(basename "$out")\`: $status" >> "$GITHUB_STEP_SUMMARY"
fi
