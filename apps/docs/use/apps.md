# Use the desktop and mobile apps

This page shows how to connect Tenzi, the desktop and mobile app, to your workspace, sign in, switch between servers
and sign out. Once you're signed in, the app shows the same pages as the browser, with the same access.

## Before you begin

- The app is installed. See [Install the desktop and mobile apps](/guide/apps).
- You have an account on the workspace, and you can sign in to it in your browser. Guests can't use the app.
- The address of your workspace, for example `https://tickets.example.com` for your own server, or
  `https://tenzi-app.chiba.llc/your-team` on the hosted service.

## Connect and sign in

The first time you open the app, it shows **Welcome to Tenzi**.

1. Choose where your workspace is:
   - **Sign in to Tenzi** for a workspace on the hosted service. Complete the **Workspace address** with your
     workspace's name, for example `https://tenzi-app.chiba.llc/your-team`.
   - **Connect to a server** for your own Ticketer. Enter the **Server address**, for example
     `https://tickets.example.com`.
2. Select **Continue** or **Connect**. The app checks the address and saves the server.
3. Your browser opens the server's **Sign in to the Tenzi app?** page. Sign in there if you aren't already, with your
   password or single sign-on.
4. Check that you just started this yourself, then select **Sign in**.
5. Your browser asks to open Tenzi. Allow it. The app opens your workspace.

While the app waits, it shows **Finish signing in in your browser**. Select **Cancel** to stop.

| If the app says                                    | What to do                                                                                                    |
| -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| There's no workspace at …                          | Check the address. On the hosted service, it ends with your workspace's name.                                 |
| … runs a version of Ticketer the app can't use yet | Ask the server's admin to update Ticketer.                                                                    |
| Use an https:// address                            | The app only uses plain `http://` for this computer (`localhost`) and private networks, and never on Android. |
| Sign-in was cancelled in the browser               | You selected **Cancel** on the sign-in page. Start again.                                                     |
| The sign-in came back from a different server      | The browser answered for another server than the one you chose. Start again.                                  |

## Switch servers

The app keeps a list of the servers you've connected to, each with its own sign-in.

1. Open the user menu at the bottom of the sidebar and select **Switch server**. On a computer, you can also select
   **Switch server…** in the tray menu.
2. Next to a server, select **Open** or **Switch**. Servers you're signed out of show **Sign in** instead.

To add another server, use the form below the list. To remove one, select the bin icon next to it: the app signs out
of it first.

## Sign out

Open the user menu and select **Sign out**. The app ends its sign-in on the server and forgets it on this device; the
server stays in the list.

You can also end the app's sign-in from elsewhere:

- Anyone: under **Account** > **Signed-in devices**, select **Sign out** next to **Tenzi app**, in the browser or
  in the app on another device.
- People on the team: in the browser, under **Account** > **Access tokens**, select **Revoke** next to
  **Tenzi app**.
- Admins: under **Settings** > **API**, for anyone.

The app is also signed out on every device when your password changes or is reset (except where you changed it), when
an admin resets your two-factor sign-in, and when an admin suspends your account.

The app then shows the Connect screen the next time it talks to the server.

## What the app keeps on your device

| What                                                             | Where                                                                                                                                                                                               |
| ---------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Your sign-in (a refresh token)                                   | The system's secure storage: Keychain on macOS and iOS, Credential Manager on Windows, the Secret Service or kernel keyring on Linux, and storage encrypted with an Android Keystore key on Android |
| The current access token                                         | Memory only, for up to an hour                                                                                                                                                                      |
| Server addresses and names, and your name and email for the list | The app's settings folder                                                                                                                                                                           |

The app talks only to the servers you add, and to GitHub to check for updates. It sends no analytics.

## Notifications

While the app runs, it shows a system notification for each new notification when its window isn't in front. On a
computer, closing the window keeps the app running in the tray; select **Quit Tenzi** in the tray menu to stop it. To
start the app when you log in, select **Start at login** in the tray menu. It's off until you turn it on.

On Android and iPhone, allow notifications when the app asks. The app then registers your phone for push
notifications, so they arrive even when the app is closed. Tap one to open its page. What pushes show, and how they
reach your phone, is up to your admin: see [Get notifications](/use/notifications#on-your-phone-in-the-app).

On Android without Google Play services, install a UnifiedPush app such as [ntfy](https://ntfy.sh) to get pushes.

## Files

Pictures and attachments show in the app as in the browser. Opening an attachment on a computer saves it to your
**Downloads** folder and opens it. On a phone, it opens in your browser through a download link made for you, so you
don't sign in again there. The link works for 5 minutes; after that, open the file again from the app.

## What's next

- [Install the desktop and mobile apps](/guide/apps)
- [Get notifications](/use/notifications)
- [Manage your account](/use/account)
