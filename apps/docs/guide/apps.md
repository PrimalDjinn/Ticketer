# Install the desktop and mobile apps

This page shows how to install Tenzi, the app for Ticketer, on Windows, macOS, Linux and Android, and what to expect
on iPhone and iPad. The app shows the same pages as the browser, keeps you signed in, and sends system notifications
while it runs. To connect it to your workspace after installing, see
[Use the desktop and mobile apps](/use/apps).

The apps aren't in the app stores yet. Until they are, you download them from the project's GitHub releases. The
downloads aren't signed by Apple or Microsoft yet, so your computer warns you the first time you open them.

## Before you begin

- A Ticketer server running this version or later, or a workspace on the hosted service. Older servers don't accept
  the app's sign-in; the app says so when you connect.
- The newest release on [GitHub](https://github.com/ChibaLLC/Ticketer/releases). Each release lists a file per
  platform.

| Platform              | File                                               | Requires                   |
| --------------------- | -------------------------------------------------- | -------------------------- |
| Windows               | `Tenzi_<version>_x64-setup.exe` (or `.msi`)        | Windows 10 or 11, 64-bit   |
| macOS (Apple silicon) | `Tenzi_<version>_aarch64.dmg`                      | macOS 11 or later          |
| macOS (Intel)         | `Tenzi_<version>_x64.dmg`                          | macOS 11 or later          |
| Linux                 | `Tenzi_<version>_amd64.deb`, `.rpm` or `.AppImage` | 64-bit, with WebKitGTK 4.1 |
| Android               | `Tenzi_<version>_android.apk`                      | Android 8 or later         |

## Install on Windows

1. Download the `-setup.exe` file and open it.
2. If **Windows protected your PC** appears, select **More info**, then **Run anyway**. This warning appears because
   the installer isn't code-signed yet.
3. Follow the installer. It installs for your user only and doesn't need an administrator.

## Install on macOS

1. Download the `.dmg` for your Mac and open it.
2. Drag **Tenzi** to **Applications**.
3. Open **Applications**, then right-click (or Control-click) **Tenzi** and select **Open**.
4. If macOS says the app "can't be opened because Apple cannot check it", go to **System Settings** >
   **Privacy & Security**, scroll down and select **Open Anyway** next to the message about Tenzi.

You do this once per download, until the app is signed and notarized.

## Install on Linux

- Debian and Ubuntu: `sudo apt install ./Tenzi_<version>_amd64.deb`
- Fedora and openSUSE: `sudo dnf install ./Tenzi-<version>-1.x86_64.rpm`
- Any distribution: make the AppImage executable (`chmod +x Tenzi_<version>_amd64.AppImage`) and run it.

The app keeps your sign-in in the Secret Service (GNOME Keyring or KWallet). On a desktop without one, it uses the
kernel keyring instead, which forgets the sign-in when you log out of the computer.

## Install on Android

Until the app is on Google Play, you install the APK yourself ("sideloading"):

1. On your phone, open the release page and download `Tenzi_<version>_android.apk`.
2. Open the downloaded file. If Android asks, allow your browser or file manager to **Install unknown apps**.
3. Select **Install**. Google Play Protect may ask you to confirm because the app isn't from the store; select
   **Install anyway**.

Updates install the same way, over the existing app. If Android says the app "isn't compatible" or "conflicts with an
existing package", the update was signed with a different key: uninstall the old app first (your servers are
forgotten; sign in again).

## iPhone and iPad

The iOS app builds, but it can't be installed on devices until it's distributed through TestFlight or the App Store.
Use Ticketer in Safari meanwhile.

## Updates

| Platform                         | How it updates                                                                                                                                                                   |
| -------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Windows, macOS, Linux (AppImage) | The app checks for a new version a minute after it starts and shows a notification. Install it from the Connect screen (tray menu > **Switch server…** > **Check for updates**). |
| Linux (`.deb`, `.rpm`)           | Download and install the new package, as above.                                                                                                                                  |
| Android                          | On the Connect screen (user menu > **Switch server**), select **Check for updates**, then **Download**, and install the APK.                                                     |

Updates are signed: the app refuses an update that wasn't signed with the project's update key. A build made without
that key (for example your own) says **Updates aren't set up in this build** instead.

## What's next

- [Use the desktop and mobile apps](/use/apps)
- [Build the apps](/guide/build-apps)
- [Get notifications](/use/notifications)
