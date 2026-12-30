# Releasing

There are three ways to make a build:

- **A tag**: GitHub Actions builds the Android APK and Axiboard Remote (the app for computers) with the desktop app, and puts them all in one draft GitHub release. This page starts there.
- **A script on your computer**: it builds for Google Play or the App Store and uploads the build there. See [From your computer, to the stores](#from-your-computer-to-the-stores).
- **An APK built on your computer**, without EAS or an Expo account: see [An APK from your computer](#an-apk-from-your-computer).

Axiboard Remote alone can be built on your computer too: see [Axiboard Remote from your computer](#axiboard-remote-from-your-computer).

The commands of this page run in `companion/`, unless they say otherwise.

Local builds are made by hand, whenever you want one; on GitHub only a tag is released.

## A tag

Axiboard, Axiboard Server, Axiboard Mobile and Axiboard Remote carry one version, and one tag releases them together. `npm run version:set -- 1.2.3`, in the root of the repository, writes it in the nine files that hold it. A release is the commit on `main` that numbers them, tagged with that number:

```bash
git tag v1.2.3 && git push origin v1.2.3
```

Pushing the tag starts nothing: a release is started by hand, `gh workflow run release.yml --ref v1.2.3`.

The **Release** workflow (`../.github/workflows/release.yml`) checks that the tag is the version every file carries, and stops there when it is not. When every gate has passed it builds, beside the desktop app, an APK for arm64, signed with the key in the repository's secrets, and Axiboard Remote for macOS (on a Mac), for Windows (on the Windows build machine, where it is signed) and for Linux (on Linux).

The tests, the typecheck and the lint of this app run before the builds, in the chain of gates of the desktop app (`../docs/quality-gates.md`): the first that fails stops everything after it, and nothing is built. When the builds have finished, one **draft** GitHub release holds the files of Axiboard, Axiboard Mobile and Axiboard Remote. Publishing it is up to you, on GitHub. When a build or a gate fails, no release is made: fix it on `main` and tag the next version.

There is no iOS build: without a paid Apple Developer account there is nothing to sign it with. [From your computer, to the stores](#from-your-computer-to-the-stores) makes one when there is, and [An IPA to sign yourself](#an-ipa-to-sign-yourself) one for your own iPhone.

From the Actions tab, **Release** also runs on a branch: it goes through the same gates and builds without a release, and the builds stay as workflow artifacts. The APK is made on `main` only: the signing key is for `main` and the `v*` tags.

The APK is made as [An APK from your computer](#an-apk-from-your-computer) makes it: `expo prebuild` and Gradle, no EAS and no Expo account. Its version code is the number of commits, so a newer APK installs over an older one, and over one built on your computer from an older commit.

## One-time setup (Android)

The workflow signs the APK with the key `npm run build:apk` made on your computer, in `~/.config/axiboard-companion/`, so an APK from a release and one built at home install over each other. Add that key to the GitHub repository as two secrets of the `android-signing` environment (Settings › Environments), which only `main` and the `v*` tags may use:

```bash
base64 -i ~/.config/axiboard-companion/android-apk.keystore | gh secret set ANDROID_KEYSTORE_BASE64 --env android-signing
gh secret set ANDROID_KEYSTORE_PASSWORD --env android-signing < ~/.config/axiboard-companion/android-apk.password
```

Without them the Android build stops with an error, and no release is made.

## Installing

- **Android**: download the APK on the phone and open it; allow installs from that source when asked. A newer APK installs over the old one and keeps the pairing.

- **Axiboard Remote**: on macOS the dmg, on Windows the installer, on Linux the AppImage, the deb or the pacman package. The Mac's is signed with Axiboard's Apple Developer ID and notarized by Apple, so it opens without a question (no right-click › Open); the Windows installer is signed with Azure Artifact Signing, and SmartScreen may still warn until the publisher has a reputation (More info › Run anyway). A newer version installs over the old one and keeps the paired computers, and the Keychain asks once for the key ("Axiboard Remote Safe Storage"): the macOS apps of a release are all signed with the same team. The first version signed with the Developer ID may ask once more, since the signature changed; a Mac on Axiboard 1.20.1 updates the desktop app to it by itself, and a Mac on 1.20.0 or on 1.19.0 or older installs it by hand once. There is no automatic update.

## From your computer, to the stores

Two scripts build on your computer and upload to the stores:

```bash
npm run release:android -- 1.2.3   # Google Play: a draft release on the internal testing track
npm run release:ios -- 1.2.3       # App Store Connect, then TestFlight
```

Each one runs the tests, builds with `eas build --local` (the `production` profile: an App Bundle for Android, an App Store IPA for iOS) and uploads with `eas submit`. The version works as in a tag; when you leave it out, the script uses the version in `app.json`. The build is kept in `dist/`. `--no-submit` builds without uploading, and is the only way to build with uncommitted changes: an upload must come from a commit. `--no-test` skips the tests. `--help` lists the options.

Nothing reaches users by itself. On Google Play the build is a draft, rolled out from Play Console. On iOS it lands in TestFlight; sending it for review is done in App Store Connect.

Both commands are interactive, so the first time EAS asks for what it is missing (signing keys, store logins) and keeps it for next time. The signing keys live on EAS.

### What each needs

- **Both**: an EAS project for the app (`npx eas-cli@latest init`, which writes its id in `app.json`), and EAS logged in with the account that owns it (`npx eas-cli@latest whoami`).
- **Android**: JDK 17 (`brew install openjdk@17`), the Android SDK (`ANDROID_HOME`, from Android Studio) and a [Google Play developer account](https://play.google.com/console/signup).
- **iOS**: Xcode, CocoaPods and fastlane (`brew install cocoapods fastlane`), and a paid [Apple Developer Program](https://developer.apple.com/programs/) membership. A free Apple ID can sign a build for your own phone (Sideloadly, AltStore) but not for the App Store.

### Every night, to the stores

`../.github/workflows/mobile-play.yml` puts the latest tag on the stores by itself, at 04:00 Europe/Rome: on Google Play on the internal testing track, and on App Store Connect in TestFlight. For each store it asks which version is there, and does nothing unless that version is older than the tag and the **Release** workflow passed on the tag. Nothing goes to the public by itself. A night that fails is tried again the next one. To do it at once: `gh workflow run mobile-play.yml`.

- **Google Play**: an App Bundle, built with `scripts/build-apk.sh --bundle`. The version there is read from the name of the release, which the upload sets: a release made by hand needs the version in its name. An upload that is not newer is refused.
- **App Store Connect**: built and signed by Expo (`eas build`, the `production` profile of `eas.json`) and submitted with the `nightly` submit profile. The Expo CLI is pinned in `tools/eas-cli`.

Setup, once:

1. In Play Console, create the app and a list of testers, and upload the first bundle by hand: Google takes the first one only there. The run keeps the bundle it built as the artifact `play-bundle`. The key of the APK is the upload key; Google signs what testers install with its own.
2. In Google Cloud, a service account, and a workload identity provider that accepts this repository's `mobile-play.yml` on `main` and lets it act as that account. No key is stored. Its two names are the repository variables `GCP_WORKLOAD_IDENTITY_PROVIDER` and `GCP_SERVICE_ACCOUNT`; until the second exists, the Google Play part is skipped.
3. In Play Console, Users and permissions: give the service account the right to release to testing tracks, for this app only.
4. In App Store Connect, create the app with the bundle id in `app.json`; its number is `ascAppId` in `eas.json`.
5. Once, on a computer: `npx eas-cli@latest credentials --platform ios`, for the `production` profile. It asks for the Apple ID of the developer account, and Expo makes and keeps the distribution certificate and the provisioning profile.
6. An access token of the Expo account, as the secret `EXPO_TOKEN` of the `macos-signing` environment. Then the repository variable `APP_STORE_UPLOAD` set to `true`: until then the App Store part is skipped.

### First time on Google Play

1. In Play Console, create the app with the package name in `app.json`.
2. `npm run release:android -- 1.0.0 --no-submit`. If EAS has no Android signing key for the app yet, the build offers to create one: accept. Upload the `.aab` from `dist/` by hand to a release on the internal testing track, because Google accepts an app's first upload only through Play Console.
3. Create a Google service account with access to the app ([how](https://expo.fyi/creating-google-service-account)). The next `npm run release:android` asks for its JSON key and keeps it on EAS. Keep the file outside this repository.

From then on, the script uploads by itself. The Play Store app and the APK from a GitHub release are signed with different keys, because Google signs store builds again with its own key. To switch from one to the other, uninstall the app and pair it again.

### First time on App Store Connect

The first `npm run release:ios` asks you to log in with the Apple ID of your developer account. EAS creates the distribution certificate and the provisioning profile. `eas submit` creates the app in App Store Connect if it is missing, and an App Store Connect API key for later uploads.

To skip the Apple login on later uploads, put the app's Apple ID in `eas.json` as `submit.production.ios.ascAppId`. It is the number under App Store Connect › App Information.

## An APK from your computer

```bash
npm run build:apk -- 1.2.3 --install
```

This builds an APK on your computer, with no EAS and no Expo account. `npx expo prebuild` generates the native project from `app.json`, and Gradle builds a release APK into `dist/`. With `--install`, the script installs it on the phone connected with USB; without it, copy the APK to the phone and open it there. The version works as in a tag. The version code is the number of commits, so a newer APK installs over an older one.

The APK is signed with a key of your own, made the first time in `~/.config/axiboard-companion/`. Keep a copy of that folder: an update must be signed with the same key. The folder was `~/.config/axiboard-mobile/` until the app joined this repository: the script stops when it finds the key only there, and says how to copy it. The APK of a GitHub release is signed with this key too (see the [one-time setup](#one-time-setup-android)), so the two install over each other. The stores sign with other keys, so to switch from a store build to this one, uninstall the app first.

It needs JDK 17 and the Android SDK, as the Google Play script does. The APK is for arm64 phones, which is nearly all of them; for others, set `ANDROID_ABIS` (for example `ANDROID_ABIS=armeabi-v7a,arm64-v8a`).

## An IPA to sign yourself

On a Mac with Xcode and CocoaPods, without any Apple account:

```bash
npx expo prebuild --platform ios && git checkout package.json
xcodebuild -workspace ios/AxiboardMobile.xcworkspace -scheme AxiboardMobile -configuration Release \
  -sdk iphoneos -destination 'generic/platform=iOS' -derivedDataPath dist/ios CODE_SIGNING_ALLOWED=NO build
mkdir -p dist/Payload && cp -R dist/ios/Build/Products/Release-iphoneos/AxiboardMobile.app dist/Payload/
(cd dist && zip -qr -y Axiboard-Mobile-unsigned.ipa Payload && rm -r Payload ios)
```

Sideloadly or AltStore signs it with your own Apple ID and puts it on your iPhone; with a free one the app runs for seven days, then it must be signed again. With the iPhone connected, `npx expo run:ios --device --configuration Release` does it all through Xcode.

## Axiboard Remote from your computer

```bash
npm run desktop:install     # once: Electron and its tools, in desktop/node_modules
npm run desktop:build:mac   # on a Mac: a dmg and a zip, for Apple silicon
npm run desktop:build:win   # an installer, for x64 and arm64
npm run desktop:build:linux # an AppImage, a deb and a pacman package, x64
```

The files go to `dist/desktop/`. Nothing in Axiboard Remote is native, so a Mac builds it for all three (the pacman package needs `bsdtar`, which a Mac has). On Linux the Windows installer needs `wine`, and the Mac's build needs a Mac. A Mac build is signed ad hoc unless it is given the Developer ID: `CSC_LINK` and `CSC_KEY_PASSWORD` sign it, and with `APPLE_API_KEY`, `APPLE_API_KEY_ID` and `APPLE_API_ISSUER` it is notarized too (the release does, with the secrets of the `macos-signing` environment). A Windows build is not signed, unless it is given a certificate with `WIN_CSC_LINK`: the release signs its own with Azure Artifact Signing, in a job of GitHub Actions that has the variables of the `windows-signing` environment (`../../docs/guide.md`, Code signing, has both). No certificate of the computer's store is picked up by itself.

While changing the code, `npm run desktop:dev` runs it from Metro, with reload on save and data of its own in `~/.axiboard-remote-dev`; `npm run desktop:start` runs it as it is packed.
