# Build the apps

This page is for contributors and maintainers. It shows how the desktop and mobile apps (`apps/native`) are put
together, how to run and build them, and which secrets the release workflow uses to sign them. To install a released
app instead, see [Install the desktop and mobile apps](/guide/apps).

## Before you begin

- The repository set up for [local development](/guide/local-development) (Node 22 or later, pnpm).
- [Rust](https://rustup.rs) (stable).
- For each platform you build, its Tauri prerequisites, as the
  [Tauri prerequisites guide](https://v2.tauri.app/start/prerequisites/) lists:
  - Linux: `libwebkit2gtk-4.1-dev`, `libayatana-appindicator3-dev`, `librsvg2-dev`, `libxdo-dev`, `patchelf`.
  - Windows: Microsoft C++ Build Tools and WebView2 (preinstalled on Windows 11).
  - macOS and iOS: Xcode.
  - Android: JDK 17, the Android SDK (platform 35, build tools) and NDK, with `ANDROID_HOME` and `NDK_HOME` set, and
    the Rust targets `aarch64-linux-android armv7-linux-androideabi i686-linux-android x86_64-linux-android`.

## How the app works

| Part                     | Where                                       | What it does                                                                                                                                   |
| ------------------------ | ------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| Pages                    | `apps/web`, built with `NUXT_TARGET=native` | The web app's pages, built client-only into `apps/web/.output-native/public` (`pnpm native:frontend`). The web and server builds don't change. |
| Native code in the pages | `apps/web/app/native/`                      | The Connect screen; points `$fetch`, `useFetch` and realtime at the chosen server with the app's token.                                        |
| Shell                    | `apps/native/src-tauri`                     | Tauri 2 (Rust): saved servers, sign-in, tokens, the `server` file protocol, tray, updates, notifications.                                      |
| Build wrapper            | `apps/native/scripts/tauri.mjs`             | Runs the Tauri CLI with signing set up from the environment.                                                                                   |
| Push plugin              | `apps/native/src-tauri/plugins/push`        | Push registration and taps on phones: FCM and UnifiedPush on Android (Kotlin), APNs on iOS (Swift).                                            |
| Push relay               | `apps/push-relay`                           | A Nitro server, built as a Cloudflare Worker or a Node server, that sends pushes to FCM and APNs for Tenzi servers. See its `README.md`.       |

Sign-in uses the server's OAuth 2.1 authorization server: the app is the built-in public client `tenzi-app`, with
PKCE and the redirect `llc.chiba.tenzi://oauth`. Its tokens act like a browser session on every route, and nowhere
else: `/api/v1` and MCP refuse them. The realtime socket takes a one-minute, one-use ticket from
`POST /api/realtime/ticket` instead of the token. Requests from the app's origins (`tauri://localhost`,
`http(s)://tauri.localhost`) get CORS without credentials, and any cookies they send are ignored.

## Run the desktop app

```sh
pnpm native:dev
```

This builds the pages, then starts the app. To change pages, run `pnpm native:frontend` again; for quicker work on the
pages themselves, use the web app (`pnpm dev`).

To test against a local server, run it (`pnpm dev`, on `http://localhost:3000`), then in the app select
**Connect to a server** and enter `http://localhost:3000`.

## Build installers

| Command                                        | Output (under `apps/native/src-tauri/target/…/bundle/`)                                                                    |
| ---------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `pnpm native:build`                            | This computer's installers: `.deb`, `.rpm`, `.AppImage` on Linux; `.dmg` and `.app` on macOS; `.exe` and `.msi` on Windows |
| `pnpm --filter @tenzi/native android:build` | `gen/android/app/build/outputs/`: a signed APK and an AAB                                                                  |
| `pnpm --filter @tenzi/native ios:build`     | An iOS build (macOS only; needs a signing team for devices)                                                                |
| `pnpm --filter @tenzi/native tauri ios build --target aarch64-sim --debug --no-sign` | An unsigned `.app` for the iOS simulator on Apple silicon, under `src-tauri/gen/apple/build/` (macOS only; what CI builds) |

`tauri.mjs` never rewrites tracked files. What a build needs (the version, the updater's public key, signing) goes in
an overlay, `apps/native/.tauri/config.json`, passed with `--config`. The Android and iOS projects are generated into
`src-tauri/gen/` on the first mobile build and aren't committed.

Build the iOS app through the Tauri CLI, not with `xcodebuild` or Xcode alone: the Xcode project's **Build Rust Code**
phase reads options that a running `tauri ios build` or `tauri ios dev` writes, and fails without them.

Without signing material, local builds make throwaway keys in `apps/native/.tauri/` (ignored by git): an updater key,
so the update path is exercised, and an Android keystore, so the APK installs. Throwaway-signed APKs can't update an
install signed with another key.

## Push notifications

On phones, the app registers for pushes with the server it signed in to (`POST /api/push/devices`), and shows the
pushes the server sends. See [Set up push notifications for the app](/admin/push-notifications) for the server's side.

| Platform | How the app gets pushes                                                                                                                                         | What the build needs                                                                                                                                                              |
| -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Android  | FCM when the build has a Firebase configuration and the phone has Google Play services; otherwise UnifiedPush, when a distributor app such as ntfy is installed | `TENZI_GOOGLE_SERVICES_JSON`: the Firebase project's `google-services.json` (its contents), or `TENZI_GOOGLE_SERVICES_FILE`, its path. Without it, the APK uses UnifiedPush only. |
| iOS      | APNs                                                                                                                                                            | A signed device build with the Push Notifications capability. `tauri.mjs` adds the `aps-environment` entitlement to the generated project.                                        |
| Desktop  | None: notifications show while the app runs                                                                                                                     | —                                                                                                                                                                                 |

`google-services.json` is never committed. `tauri.mjs` writes the values the Google Services Gradle plugin would
generate into `src-tauri/gen/android/app/src/main/res/values/tenzi-firebase.xml`, and Firebase starts from those.
The Android app's package name in Firebase must be `llc.chiba.tenzi`.

FCM pushes for the published app go through the push relay, which holds the same Firebase project's service account.
If you publish your own build with your own Firebase project, its servers can send FCM directly with
`NUXT_FCM_SERVICE_ACCOUNT` instead.

Android builds and the Kotlin code are checked in CI. The iOS plugin compiles in CI's simulator build; APNs only works
in a signed device build, which needs the Apple Developer account.

## Signing and release secrets

Pushing a tag `v*` runs `.github/workflows/native.yml`. It builds every platform into a draft GitHub release, with
`latest.json` for the updater. A step whose secrets are missing is skipped with a notice; the build goes on unsigned.

| Secret or variable                                                          | Kind     | Used for                                                                                                                                                           |
| --------------------------------------------------------------------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `TAURI_SIGNING_PRIVATE_KEY`, `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`           | Secrets  | Signing desktop updates. Make them with `pnpm --filter @tenzi/native exec tauri signer generate -w tenzi-updater.key`.                                          |
| `TAURI_UPDATER_PUBKEY`                                                      | Variable | The public half (`tenzi-updater.key.pub`), built into the app. Without it, the app doesn't check for updates. You can also commit it as `apps/native/updater.pub`. |
| `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`      | Secrets  | Signing the APK and AAB: `base64 -w0 release.jks`. Keep the keystore safe; Android only updates an app signed with the same key.                                   |
| `APPLE_CERTIFICATE`, `APPLE_CERTIFICATE_PASSWORD`, `APPLE_SIGNING_IDENTITY` | Secrets  | Signing the macOS app (a Developer ID Application certificate, as base64 `.p12`).                                                                                  |
| `APPLE_ID`, `APPLE_PASSWORD`, `APPLE_TEAM_ID`                               | Secrets  | Notarizing the macOS app (an app-specific password).                                                                                                               |
| `TENZI_GOOGLE_SERVICES_JSON`                                                | Secret   | FCM in the Android app: the Firebase project's `google-services.json`. Without it, Android pushes come through UnifiedPush only.                                   |

Windows code signing isn't set up yet. Build-time settings for forks: `TENZI_HOSTED_URL` (the address offered by
**Sign in to Tenzi**) and `TENZI_UPDATE_URL` (where `latest.json` is).

Releases stay drafts: check the files, then publish the release. Publishing makes it the newest release, which is
where installed apps look for updates.

## What's next

- [Install the desktop and mobile apps](/guide/apps)
- [Set up push notifications for the app](/admin/push-notifications)
- [Local development](/guide/local-development)
- The store checklist in `apps/native/store/README.md`
