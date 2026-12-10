# Publishing Tenzi to the app stores

The apps build for every platform and are ready to submit, but nothing is published yet: each store needs a paid
developer account first. Until then, Android ships as a sideloaded APK, desktop as unsigned downloads, and iOS is
built for the simulator in CI (see `apps/docs/guide/apps.md`).

This checklist lists what each store asks for. Text marked **TODO** must be written or decided by the owner; nothing
here has been submitted or reviewed.

## What the app does with data

These are the facts the privacy forms below are based on. Re-check them whenever the app changes.

- The app sends no analytics, crash reports or advertising identifiers, and has no third-party SDKs that do.
- It talks only to the Ticketer servers the person adds, and to GitHub (`latest.json` on the newest release) to check
  for updates. GitHub sees the device's IP address when it checks.
- Through the server, the person reads and writes what they do in the browser: their name, email address and profile
  picture, tickets, comments, chat messages and attachments. That data lives on the server, operated by whoever runs
  it (the organisation, or Chiba LLC for the hosted service), not by the app.
- On the device it keeps: server addresses and names, the signed-in person's name and email (for the server list), and
  a refresh token in the OS secure storage. The access token stays in memory.
- Traffic is HTTPS. The app accepts plain HTTP only for `localhost` and private network addresses.
- People can delete their account from **Account** in the app (it's the web page), and sign out, which revokes the
  app's sign-in on the server.
- No location, contacts, camera, microphone, health or payment data. Notifications are local (shown while the app
  runs); there is no push service.

## Every store

| Item                                                | Value                                                                                                                                                                             |
| --------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Name                                                | Tenzi                                                                                                                                                                             |
| Subtitle / short description (≤ 30 / 80 characters) | **TODO**, for example "Tickets, chats and projects for your team"                                                                                                                 |
| Full description                                    | **TODO**. Start from the `longDescription` in `src-tauri/tauri.conf.json`. Don't promise features that aren't built (push notifications, offline mode).                           |
| Category                                            | Productivity (Business as secondary where offered)                                                                                                                                |
| Keywords (Apple, ≤ 100 characters)                  | **TODO**                                                                                                                                                                          |
| Support URL                                         | **TODO**, for example the GitHub issues page or a support page on the hosted service                                                                                              |
| Marketing URL                                       | **TODO** (optional)                                                                                                                                                               |
| Privacy policy URL                                  | **TODO: required by every store, and none exists yet.** It must cover the hosted service (Chiba LLC as operator) and say that self-hosted servers are run by their own operators. |
| Contact email                                       | **TODO** (the owner's support address)                                                                                                                                            |
| Screenshots                                         | **TODO**: the Connect screen, the dashboard, a ticket, a chat, on each form factor below                                                                                          |
| Test account for review                             | **TODO**: a workspace on the hosted service with a reviewer account, and its address. Reviewers must be able to sign in without help.                                             |

## Google Play

- **Account**: Google Play Console developer account (one-time fee), with identity verification. Organisation
  accounts need a D-U-N-S number.
- **Upload**: the AAB from the release (`Tenzi_<version>_android.aab`). Enrol in Play App Signing; the keystore in
  `ANDROID_KEYSTORE_BASE64` becomes the upload key.
- **Target API level**: check that the generated project's `targetSdk` meets Play's current requirement before each
  submission.
- **Store listing graphics**: 512 × 512 icon (from `icons/icon.svg`), 1024 × 500 feature graphic (**TODO**), phone and
  7"/10" tablet screenshots.
- **Content rating**: questionnaire; the app has user-generated content (comments, chats) moderated by the server's
  admins.
- **Data safety** (answers from the facts above):

  | Question                                                                     | Answer                                                                                           |
  | ---------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
  | Does the app collect or share user data?                                     | Yes, collected (the hosted service is operated by the developer). Not shared with third parties. |
  | Personal info                                                                | Name, email address, user IDs: collected, required, for app functionality and account management |
  | Messages                                                                     | Other in-app messages (comments, chats): collected, for app functionality                        |
  | Photos and videos, Files and docs                                            | Collected when the person attaches them, optional, for app functionality                         |
  | Location, financial, health, contacts, device IDs, app activity, web history | Not collected                                                                                    |
  | Encrypted in transit                                                         | Yes                                                                                              |
  | Can people ask for deletion?                                                 | Yes: **Account** > delete account, or the server's admin                                         |
  | Ads                                                                          | No                                                                                               |

- **Sideloading note**: Google is introducing developer verification for apps installed outside Play on certified
  devices in some countries. Check its status before relying on APK downloads for those regions.

## Apple App Store (iOS)

- **Account**: Apple Developer Program (yearly fee). Set `bundle.iOS.developmentTeam` (or `APPLE_DEVELOPMENT_TEAM`),
  then add device and TestFlight builds to CI (an App Store Connect API key and a distribution certificate).
- **Bundle ID**: `llc.chiba.tenzi`, registered in the developer account.
- **Review risks to prepare for**:
  - Guideline 4.2 (minimum functionality): an app that wraps a website can be rejected. Point out what the app adds:
    multiple servers, system sign-in and keychain storage, notifications. **TODO**: decide whether push notifications
    are needed before submission.
  - Guideline 5.1.1(v): account deletion must be possible in the app. It is, on the **Account** page.
  - Guideline 4.8 (Sign in with Apple) doesn't apply while sign-in is the server's own account or an organisation's
    single sign-on.
- **App Privacy ("nutrition label")**, from the facts above:

  | Data type                                                                                             | Collected | Linked to the person | Used for tracking | Purpose           |
  | ----------------------------------------------------------------------------------------------------- | --------- | -------------------- | ----------------- | ----------------- |
  | Contact info: name, email address                                                                     | Yes       | Yes                  | No                | App functionality |
  | User content: other user content (comments, chats), photos or videos (attachments)                    | Yes       | Yes                  | No                | App functionality |
  | Identifiers: user ID                                                                                  | Yes       | Yes                  | No                | App functionality |
  | Everything else (location, usage data, diagnostics, contacts, financial, health, purchases, browsing) | No        |                      |                   |                   |

- **Export compliance**: the app uses only standard HTTPS encryption (exempt); answer the encryption questions
  accordingly.
- **Screenshots**: 6.9" and 6.5" iPhone, 13" iPad.

## Mac App Store (optional)

The Developer ID build in the GitHub release needs no store. A Mac App Store build would need the App Sandbox, an App
Store provisioning profile, and the in-app updater turned off (the store updates it). Not set up.

## Microsoft Store (optional)

The Store accepts the existing installer as a Win32 app (`.exe` or `.msi` at an HTTPS address). Needs a Partner Center
account. Code-sign the installer first (Azure Trusted Signing or a certificate) so SmartScreen stops warning; not set up.

## Before each release

1. Bump the version: tag `vX.Y.Z` (CI stamps it into the app).
2. Check the draft release: every platform's file, `latest.json` with an `android` entry.
3. Install the APK over the previous version on a phone, and update a desktop install from the previous release.
4. Publish the release.
