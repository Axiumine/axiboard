#!/usr/bin/env bash
# SPDX-License-Identifier: GPL-3.0-only
# Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
# Builds the iOS app on a Mac and uploads it to App Store Connect, where it shows up in TestFlight once Apple has
# processed it. No EAS and no Expo account. Sending it for review stays a decision made in App Store Connect.
#
#   scripts/upload-ios.sh 1.2.3 [--no-upload]
#
#   1.2.3        the app version (expo.version)
#   --no-upload  build the archive only (dist/ios.xcarchive): needs no key
#
# Needs Xcode and CocoaPods, and for the upload an App Store Connect key with the Admin role: APPLE_API_KEY (the path of
# the .p8 file), APPLE_API_KEY_ID and APPLE_API_ISSUER. Apple keeps the distribution certificate and signs with it
# (cloud signing), so there is no certificate to store. The archive is not signed: the app has no capability that needs
# an entitlement of its own (its notifications are local), and the export signs it.
# shellcheck source=/dev/null
source "$(dirname "$0")/release-common.sh"

version="${1:-}"
upload=1
[[ "${2:-}" != --no-upload ]] || upload=0
[[ "$version" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || fail "usage: scripts/upload-ios.sh 1.2.3 [--no-upload]"
[[ "$(uname)" == Darwin ]] || fail "iOS builds need a Mac"
if ((upload)); then : "${APPLE_API_KEY:?}" "${APPLE_API_KEY_ID:?}" "${APPLE_API_ISSUER:?}"; fi

team=$(sed -n "s/^export const TEAM = '\(.*\)';$/\1/p" ../scripts/sign-mac.mjs)
[[ -n "$team" ]] || fail "no Apple team in scripts/sign-mac.mjs"

# The build number: whole minutes since 2026-01-01. Apple wants a new one for every upload of a version.
build=$((($(date +%s) - 1767225600) / 60))
pin_app_json "$version"
node -e '
  const fs = require("fs");
  const cfg = JSON.parse(fs.readFileSync("app.json", "utf8"));
  cfg.expo.ios.buildNumber = process.argv[1];
  fs.writeFileSync("app.json", JSON.stringify(cfg, null, 2) + "\n");
' "$build"

# The native project is made again from app.json, as in build-apk.sh.
keep_file package.json
CI=1 npx expo prebuild --platform ios --no-install
(cd ios && pod install)

rm -rf dist/ios.xcarchive
# Prebuild names the project after the app.
workspace=$(echo ios/*.xcworkspace)
xcodebuild archive -workspace "$workspace" -scheme "$(basename "$workspace" .xcworkspace)" -configuration Release \
  -destination 'generic/platform=iOS' -archivePath dist/ios.xcarchive CODE_SIGNING_ALLOWED=NO
echo "Built dist/ios.xcarchive: $version ($build)"
if ((!upload)); then exit 0; fi

options=$(mktemp)
cat > "$options" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>method</key><string>app-store-connect</string>
  <key>destination</key><string>upload</string>
  <key>signingStyle</key><string>automatic</string>
  <key>teamID</key><string>$team</string>
  <key>manageAppVersionAndBuildNumber</key><false/>
</dict></plist>
PLIST
xcodebuild -exportArchive -archivePath dist/ios.xcarchive -exportPath dist/ios -exportOptionsPlist "$options" \
  -allowProvisioningUpdates -authenticationKeyPath "$APPLE_API_KEY" -authenticationKeyID "$APPLE_API_KEY_ID" \
  -authenticationKeyIssuerID "$APPLE_API_ISSUER"
rm -f "$options"
echo "Uploaded $version ($build) to App Store Connect"
