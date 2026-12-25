#!/usr/bin/env bash
# SPDX-License-Identifier: GPL-3.0-only
# Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
# Builds an Android APK on this computer, to install on a phone by hand.
#
#   scripts/build-apk.sh [1.2.3] [--install | --bundle]
#   npm run build:apk -- 1.2.3 --install
#
# No EAS and no Expo account: `expo prebuild` makes the native project and
# Gradle builds a release APK, signed with a key of your own.
#
#   1.2.3      the app version (expo.version); app.json's when left out
#   --install  install it on the phone connected with USB (adb)
#   --bundle   an App Bundle (.aab) for Google Play instead of the APK; the
#              key only proves who uploads it, Google signs what users get
#
# The APK goes to dist/Axiboard-Mobile-<version>.apk. It is for arm64
# phones, nearly all of them today: set ANDROID_ABIS (e.g.
# "armeabi-v7a,arm64-v8a") for others. The version code is the number of
# commits, so a newer build installs over an older one.
#
# The signing key is made the first time, in ~/.config/axiboard-companion/
# (outside the repository): keep a copy of it. An update must be signed with
# the same key. The Release workflow signs with this key too, from the
# repository's secrets (it puts it where this script looks, through
# XDG_CONFIG_HOME), so its APK and this one install over each other; the
# stores sign with other keys, so switching to one means uninstalling first.
#
# Needs JDK 17 and the Android SDK (ANDROID_HOME).
# shellcheck source=/dev/null
source "$(dirname "$0")/release-common.sh"

version=""
install=0
task=assembleRelease
ext=apk
gradle_options=()
while (($#)); do
  case "$1" in
    --install) install=1 ;;
    --bundle)
      task=bundleRelease
      ext=aab
      # A bundle needs more than the 512 MB of metaspace that Expo's template gives Gradle.
      gradle_options=("-Dorg.gradle.jvmargs=-Xmx4g -XX:MaxMetaspaceSize=1g")
      ;;
    -h | --help)
      awk '/^# (SPDX-License-Identifier|Copyright)/ { next } NR > 1 && /^#/ { sub(/^# ?/, ""); print; next } NR > 1 { exit }' "$0"
      exit 0
      ;;
    -*) fail "unknown option '$1' (see --help)" ;;
    *)
      [[ -z "$version" ]] || fail "one version only (see --help)"
      version="${1#v}"
      ;;
  esac
  shift
done
if [[ -n "$version" && ! "$version" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
  fail "'$version' is not MAJOR.MINOR.PATCH"
fi
if ((install)) && [[ "$ext" == aab ]]; then fail "a bundle cannot be installed: leave out --install or --bundle"; fi

android_toolchain

config="${XDG_CONFIG_HOME:-$HOME/.config}"
keys="$config/axiboard-companion"
keystore="$keys/android-apk.keystore"
password_file="$keys/android-apk.password"
# The folder had another name. A new key would make APKs that do not install over the ones signed with that one.
if [[ ! -f "$keystore" && -f "$config/axiboard-mobile/android-apk.keystore" ]]; then
  fail "the signing key is in $config/axiboard-mobile, its folder's old name: copy it with cp -Rp '$config/axiboard-mobile' '$keys'"
fi
if [[ ! -f "$keystore" ]]; then
  mkdir -p "$keys"
  chmod 700 "$keys"
  (umask 077 && openssl rand -hex 24 >"$password_file")
  "$JAVA_HOME/bin/keytool" -genkeypair -keystore "$keystore" -storetype PKCS12 \
    -alias axiboard -keyalg RSA -keysize 4096 -validity 36500 \
    -dname "CN=Axiboard Mobile" \
    -storepass:file "$password_file" -keypass:file "$password_file"
  echo "Made a signing key in $keys: keep a copy of it"
fi
password=$(<"$password_file")

[[ -n "$version" ]] || version=$(node -p 'require("./app.json").expo.version')
pin_app_json "$version" "$(git rev-list --count HEAD)"

# The native project is made again from app.json every time (android/ is not
# committed), so a change to app.json or a plugin always reaches the APK.
# Prebuild also rewrites the android and ios scripts in package.json.
#
# When android/ was made for another package id (the app was renamed), prebuild
# clears it and makes it afresh by itself, so the APK never keeps the old id.
keep_file package.json
CI=1 npx expo prebuild --platform android --no-install

(cd android && ./gradlew "$task" ${gradle_options[@]+"${gradle_options[@]}"} \
  -PreactNativeArchitectures="${ANDROID_ABIS:-arm64-v8a}" \
  -Pandroid.injected.signing.store.file="$keystore" \
  -Pandroid.injected.signing.store.password="$password" \
  -Pandroid.injected.signing.key.alias=axiboard \
  -Pandroid.injected.signing.key.password="$password")

mkdir -p dist
out="dist/Axiboard-Mobile-$version.$ext"
built=(android/app/build/outputs/*/release/app-release."$ext")
cp "${built[0]}" "$out"
echo "Built $out"

if ((install)); then
  "$ANDROID_HOME/platform-tools/adb" install -r "$out"
fi
